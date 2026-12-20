# porneste_tot.ps1 - pornirea idempotenta a serverului AI dupa repornire / logare (propunere Rocky, 20.12.2026; NU e instalat).
# Ordinea = ordinea din componente.json (retea -> Tailscale -> Edge 9333 -> Edge 9334 -> Edge 9335 -> Desktop Commander -> Ollama ->
# punti -> sarcinile de supraveghere). Pentru fiecare componenta foloseste ACEEASI evaluare ca verifica_pornire.ps1 (pornire_lib.ps1).
#
# Ce face (doar ce lipseste):
#   - Edge CDP oprit (nici portul, nici profilul in uz) -> il porneste cu profilul si portul din config (doar 127.0.0.1);
#   - taburi lipsa intr-un Edge pornit -> le deschide cu PUT /json/new (tab NOU); taburile existente NU sunt atinse / reincarcate;
#     deschide doar dupa ce lista de taburi s-a "asezat" (doua citiri identice, nicio pagina in incarcare) si doar daca lacatul
#     WhatsApp al acelui Edge e liber si nu e lucru manual in ultimele 15 min (altfel AMANAT, la rularea urmatoare);
#   - proces / port / punte lipsa -> porneste SARCINA programata existenta care il tine (Start-ScheduledTask), nu o copie proprie.
# Ce NU face: nu opreste / nu omoara nimic, nu porneste servicii (cer admin), nu deschide un al doilea Edge pe un profil deja deschis,
#   nu navigheaza, nu trimite mesaje, nu citeste secrete, nu creeaza sarcini.
# -Simulare: calculeaza si scrie ce AR face, fara nicio actiune (citirile raman: procese, porturi, GET /json/list).
# Iesire: 0 = toate obligatoriile OK la final; 1 = ceva obligatoriu lipseste inca; 2 = eroare / alta instanta ruleaza.
param([string]$Config = '', [switch]$Simulare, [switch]$BlocheazaEcran)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$aici = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Config) { $Config = Join-Path $aici 'componente.json' }
. (Join-Path $aici 'pornire_lib.ps1')

$script:Jurnal = $null
function Scrie([string]$m) {
  $linie = '{0} {1}{2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $(if ($Simulare) { '[SIMULARE] ' } else { '' }), (ConvertTo-TextSigur $m)
  [Console]::Out.WriteLine($linie)   # NU pe pipeline: functiile care intorc valori (Start-EdgeCdp) nu trebuie sa intoarca si textul
  if ($script:Jurnal) { try { [IO.File]::AppendAllText($script:Jurnal, $linie + "`r`n", (New-Object Text.UTF8Encoding $false)) } catch {} }
}

# Lista paginilor "asezata": doua citiri identice la 3 s, fara pagini in incarcare. $null = nu s-a asezat in MaxS (nu se deschide nimic).
function Wait-TaburiAsezate([int]$Port, [int]$MaxS) {
  $pana = (Get-Date).AddSeconds($MaxS); $prev = $null
  do {
    $l = $null; try { $l = @(Get-PaginiCdp $Port) } catch { $l = $null }
    if ($null -ne $l -and @($l | Where-Object { Test-PaginaInTranzitie $_ }).Count -eq 0) {
      $cheie = (@($l | Sort-Object) -join "`n")
      if ($null -ne $prev -and $prev -eq $cheie) { return ,$l }
      $prev = $cheie
    } else { $prev = $null }
    if ($Simulare) { if ($null -ne $l) { return ,$l } else { return $null } }   # in simulare: o singura citire, fara asteptare
    Start-Sleep -Seconds 3
  } while ((Get-Date) -lt $pana)
  $null
}

function Start-EdgeCdp($c, $cfg) {
  $url = @(@($c.taburi) | Where-Object { $_ -and [int]$_.minim -gt 0 } | Select-Object -First 1)
  $arg = @("--remote-debugging-port=$($c.port)", '--remote-debugging-address=127.0.0.1', "--user-data-dir=`"$($c.profil)`"", '--no-first-run')
  if ((Test-Proprietate $c 'argumente_extra') -and $c.argumente_extra) { $arg += @($c.argumente_extra | Where-Object { [string]$_ -match '^--[a-z0-9-]+(=[A-Za-z0-9_.:,-]+)?$' }) }
  if ($url.Count -gt 0) { $arg += [string]$url[0].url }
  if ($Simulare) { Scrie "$($c.id): AR PORNI Edge pe $($c.port) cu profilul lui (primul tab: $(if ($url.Count) { $url[0].id } else { '-' }))"; return $true }
  Scrie "$($c.id): pornesc Edge pe $($c.port)"
  Start-Process -FilePath ([string]$cfg.edge_exe) -ArgumentList $arg | Out-Null
  $pana = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $pana) { if (Test-CdpRaspunde ([int]$c.port)) { Scrie "$($c.id): CDP raspunde"; return $true }; Start-Sleep -Seconds 2 }
  Scrie "$($c.id): CDP nu raspunde dupa 60 s"; $false
}

$script:AsezareMaxS = 60   # testele il scurteaza
function Open-TaburiLipsa($c, $cfg) {
  $port = [int]$c.port
  $pagini = Wait-TaburiAsezate $port $script:AsezareMaxS
  if ($null -eq $pagini) { Scrie "$($c.id): taburile nu s-au asezat in $($script:AsezareMaxS) s - AMANAT (nu deschid nimic ca sa nu dublez)"; return }
  $lac = if ((Test-Proprietate $c 'lacat_wa') -and $c.lacat_wa) { [string]$c.lacat_wa } else { '' }
  foreach ($d in @(Get-DecizieTaburi $pagini @($c.taburi) '')) {
    if ($d.stare -ne 'LIPSA') { continue }
    # lacatul se reverifica IMEDIAT inaintea fiecarei deschideri (o sesiune poate incepe sa trimita intre timp)
    $ocupat = Get-OcupatWa ([string]$cfg.dosar_lacat_wa) $lac ([string]$cfg.fisier_wa_manual) (Get-Date)
    if ($ocupat) { Scrie "$($c.id)/$($d.id): AMANAT - $ocupat"; continue }
    for ($k = 0; $k -lt [int]$d.deschide; $k++) {
      if ($Simulare) { Scrie "$($c.id)/$($d.id): AR DESCHIDE un tab nou"; continue }
      $err = ''
      try { $null = Invoke-RestMethod -Uri ("http://127.0.0.1:$port/json/new?" + [Uri]::EscapeDataString($d.url)) -Method Put -TimeoutSec 10 -UseBasicParsing }
      catch { $err = $_.Exception.GetType().Name }
      # rezultat ambiguu (timeout) = NU reincerc orbeste: recitesc si numar (L05); ce lipseste ramane pentru rularea urmatoare
      Start-Sleep -Seconds 2
      $n = -1; try { $n = @(@(Get-PaginiCdp $port) | Where-Object { Test-PotrivireTab $_ ($c.taburi | Where-Object { $_.id -eq $d.id } | Select-Object -First 1) }).Count } catch {}
      Scrie ("$($c.id)/$($d.id): " + $(if ($err) { "cerere de tab nou cu raspuns incert ($err), nu reincerc" } else { 'tab nou deschis' }) + "; acum $n potrivite")
      if ($err) { break }
    }
  }
}

function Start-SarcinaExistenta($c) {
  if (-not ((Test-Proprietate $c 'sarcina') -and $c.sarcina)) { return }
  $s = Split-NumeSarcina ([string]$c.sarcina)
  $t = Get-ScheduledTask -TaskPath $s.cale -TaskName $s.nume -ErrorAction SilentlyContinue
  if (-not $t) { Scrie "$($c.id): sarcina '$($s.nume)' nu exista - nu pornesc nimic altceva"; return }
  if ([string]$t.State -eq 'Disabled') { Scrie "$($c.id): sarcina '$($s.nume)' e dezactivata - o lasa asa (decizie umana)"; return }
  if ([string]$t.State -eq 'Running') { Scrie "$($c.id): sarcina '$($s.nume)' ruleaza deja"; return }
  if ($Simulare) { Scrie "$($c.id): AR PORNI sarcina '$($s.nume)'"; return }
  Start-ScheduledTask -TaskPath $s.cale -TaskName $s.nume
  Scrie "$($c.id): pornita sarcina '$($s.nume)'"
}

# incarcat cu ". porneste_tot.ps1" (teste_pornire.ps1): doar functiile, fara rularea de mai jos
if ($MyInvocation.InvocationName -eq '.') { return }

$mutex = $null
try {
  $cfg = Read-ConfigPornire $Config
  if ((Test-Proprietate $cfg 'jurnal') -and $cfg.jurnal) {
    $script:Jurnal = [string]$cfg.jurnal
    $dj = Split-Path -Parent $script:Jurnal; if (-not (Test-Path -LiteralPath $dj)) { New-Item -ItemType Directory -Path $dj -Force | Out-Null }
  }
  $nou = $false
  $mutex = New-Object Threading.Mutex($false, 'Local\GazpetPornesteTot')
  try { $nou = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $nou = $true }
  if (-not $nou) { $mutex = $null; Scrie 'alta instanta porneste_tot ruleaza - ies'; exit 2 }
  Scrie "START porneste_tot ($(@($cfg.componente).Count) componente)"

  foreach ($c in @($cfg.componente)) {
    $r = $null
    try {
      $r = Get-StareComponenta $c $cfg (Get-InstantaneuProcese) (Get-Date)
      # Edge pornit de altcineva (sarcina veche de la logare) chiar acum: profil deschis, CDP inca nu asculta -> astept cel mult 60 s
      if ($c.tip -eq 'edge' -and -not $Simulare) {
        for ($i = 0; $i -lt 6 -and $r.date -and $r.date.decizie -eq 'PROFIL_FARA_CDP'; $i++) { Start-Sleep -Seconds 10; $r = Get-StareComponenta $c $cfg (Get-InstantaneuProcese) (Get-Date) }
      }
      if ($c.tip -eq 'retea' -and $r.stare -ne 'OK' -and -not $Simulare) {
        $max = if ((Test-Proprietate $c 'asteptare_max_s') -and $c.asteptare_max_s -is [int]) { [int]$c.asteptare_max_s } else { 600 }
        $pana = (Get-Date).AddSeconds($max)
        while ($r.stare -ne 'OK' -and (Get-Date) -lt $pana) { Start-Sleep -Seconds 15; $r = Get-StareComponenta $c $cfg @() (Get-Date) }
      }
      Scrie ("{0}: {1} - {2}" -f $c.id, $r.stare, $r.detaliu)
      switch ($r.actiune) {
        'porneste_edge' { if (Start-EdgeCdp $c $cfg) { Open-TaburiLipsa $c $cfg } }
        'deschide_taburi' { Open-TaburiLipsa $c $cfg }
        'porneste_sarcina' { Start-SarcinaExistenta $c }
        default { }
      }
    } catch { Scrie ("{0}: EROARE {1}" -f $c.id, $_.Exception.GetType().Name) }
  }

  # starea de la final, cu aceeasi evaluare ca verificarea
  $procese = Get-InstantaneuProcese
  $fin = @(foreach ($c in @($cfg.componente)) { try { Get-StareComponenta $c $cfg $procese (Get-Date) } catch { New-Rezultat $c 'LIPSA' 'eroare la verificare' } })
  $agg = Get-StareAgregata $fin
  foreach ($r in @($fin | Where-Object { $_.stare -ne 'OK' })) { Scrie ("FINAL {0}: {1} - {2}" -f $r.id, $r.stare, $r.detaliu) }
  Scrie "GATA porneste_tot: $agg"
  if ($BlocheazaEcran -and -not $Simulare) { Scrie 'blochez ecranul (sesiunea ramane logata)'; & rundll32.exe user32.dll,LockWorkStation }
  if ($agg -eq 'LIPSA') { exit 1 } else { exit 0 }
} catch {
  Scrie ("EROARE porneste_tot: " + $_.Exception.Message)
  exit 2
} finally {
  if ($mutex) { try { $mutex.ReleaseMutex() } catch {}; $mutex.Dispose() }
}
