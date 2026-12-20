# pornire_lib.ps1 - functiile comune pentru porneste_tot.ps1 (pornire idempotenta) si verifica_pornire.ps1 (OK / LIPSA / NECUNOSCUT).
# O singura definitie pentru "ce inseamna pornit" (L19): ambele scripturi folosesc Get-StareSigura de mai jos, iar teste_pornire.ps1
# testeaza functiile pe cazuri fixe (sondele pot fi inlocuite in teste: Get-InstantaneuProcese, Get-AscultatoriToate, Get-PaginiCdp, Get-SarciniToate).
# Windows PowerShell 5.1. Fara secrete: nu citeste continutul niciunui fisier secret si nicio valoare de parola din registry.
#
# Stari pe componenta (r2, dupa Jakarinos r1):
#   OK         - verificat si utilizabil
#   LIPSA      - verificat: lipseste SAU e intr-o stare care o face neutilizabila (ex. 2 taburi Gemini, port ocupat de alt proces)
#   NECUNOSCUT - nu s-a putut verifica (sonda esuata, timeout, linie de comanda necitibila): NU e OK
# Agregat (doar componentele obligatorii): LIPSA (exit 1) daca exista o lipsa confirmata; altfel NECUNOSCUT (exit 2) daca exista
# o componenta neverificabila; altfel OK (exit 0). Componentele optionale apar in raport, dar nu schimba agregatul.
Set-StrictMode -Version 2.0

$script:TipuriComponente = @('retea', 'serviciu', 'edge', 'proces', 'port', 'punti', 'sarcini', 'cale')
$script:ArgumenteEdgePermise = @('--disable-sync', '--no-default-browser-check')   # orice alt argument = config refuzat
$script:TimeoutRegex = [TimeSpan]::FromSeconds(1)

# ---------------------------------------------------------------------------------------------------------------
# Configuratia (componente.json): citire + validare stricta. Configuratia e PRIVILEGIATA (alege executabilul, sarcinile, jurnalul):
# copia instalata sta in dosar cu ACL strict (doar adminii scriu).
# ---------------------------------------------------------------------------------------------------------------
function Read-ConfigPornire([string]$Cale) {
  if (-not (Test-Path -LiteralPath $Cale -PathType Leaf)) { throw "config lipsa: $Cale" }
  $text = [IO.File]::ReadAllText($Cale, [Text.Encoding]::UTF8)
  $cfg = $text | ConvertFrom-Json
  $erori = @(Test-ConfigPornire $cfg)
  if ($erori.Count -gt 0) { throw ("config invalid: " + ($erori -join '; ')) }
  $cfg
}

function Test-Proprietate($o, [string]$nume) { $null -ne $o -and ($o.PSObject.Properties.Name -contains $nume) }
function Get-Camp($o, [string]$nume) { if (Test-Proprietate $o $nume) { $o.$nume } else { $null } }

function Test-ConfigPornire($cfg) {
  $e = New-Object System.Collections.Generic.List[string]
  if (-not (Test-Proprietate $cfg 'versiune') -or $cfg.versiune -ne 2) { $e.Add('versiune trebuie sa fie 2') }
  if (-not (Test-Proprietate $cfg 'componente') -or @($cfg.componente).Count -eq 0) { $e.Add('componente lipsa'); return $e }
  if (-not ([string](Get-Camp $cfg 'edge_exe') -match '^[A-Za-z]:\\.+\\msedge\.exe$')) { $e.Add('edge_exe invalid') }
  if (-not ([string](Get-Camp $cfg 'dosar_lacat_wa') -match '^[A-Za-z]:\\')) { $e.Add('dosar_lacat_wa invalid') }
  if (-not ([string](Get-Camp $cfg 'fisier_wa_manual') -match '^[A-Za-z]:\\')) { $e.Add('fisier_wa_manual invalid') }
  if ((Test-Proprietate $cfg 'jurnal') -and $cfg.jurnal -and -not ([string]$cfg.jurnal -match '^[A-Za-z]:\\[^"]+\.log$')) { $e.Add('jurnal: cale X:\...\*.log') }
  foreach ($k in 'reluari', 'pauza_reluare_s') { if ((Test-Proprietate $cfg $k) -and -not ($cfg.$k -is [int] -and $cfg.$k -ge 0 -and $cfg.$k -le 3600)) { $e.Add("$k intreg 0-3600") } }
  $ids = @{}; $porturi = @{}
  foreach ($c in @($cfg.componente)) {
    $id = [string](Get-Camp $c 'id')
    if ($id -notmatch '^[a-z0-9_]{2,40}$') { $e.Add("id invalid: '$id'"); continue }
    if ($ids.ContainsKey($id)) { $e.Add("id dublat: $id") }; $ids[$id] = 1
    $tip = [string](Get-Camp $c 'tip')
    if ($script:TipuriComponente -notcontains $tip) { $e.Add("$id`: tip necunoscut '$tip'"); continue }
    if ((Get-Camp $c 'obligatoriu') -isnot [bool]) { $e.Add("$id`: obligatoriu trebuie sa fie true/false") }
    $sarc = Get-Camp $c 'sarcina'
    if ($sarc -and [string]$sarc -notmatch '^\\([^\\]+\\)*[^\\]+$') { $e.Add("$id`: sarcina = cale completa \...\nume") }
    switch ($tip) {
      'retea' { if (@(Get-Camp $c 'tinte').Count -eq 0 -or @(@(Get-Camp $c 'tinte') | Where-Object { [string]$_ -notmatch '^[a-z0-9.-]+:\d{1,5}$' }).Count -gt 0) { $e.Add("$id`: tinte host:port") } }
      'serviciu' { if ([string](Get-Camp $c 'serviciu') -notmatch '^[A-Za-z0-9_.-]{2,80}$') { $e.Add("$id`: serviciu invalid") } }
      'port' { $p = Get-Camp $c 'port'; if (-not ($p -is [int] -and $p -gt 0 -and $p -lt 65536)) { $e.Add("$id`: port invalid") } }
      'proces' {
        if ([string](Get-Camp $c 'potrivire_comanda') -eq '' -or [string](Get-Camp $c 'nume_proces') -notmatch '^[A-Za-z0-9_. -]+\.exe$') { $e.Add("$id`: proces fara potrivire / nume_proces") }
        else { try { [void][regex]::new([string]$c.potrivire_comanda, 'IgnoreCase', $script:TimeoutRegex) } catch { $e.Add("$id`: regex invalid") } }
      }
      'punti' { if (@(Get-Camp $c 'nume').Count -eq 0) { $e.Add("$id`: lista de punti goala") } }
      'sarcini' { if (@(Get-Camp $c 'nume').Count -eq 0 -or @(@($c.nume) | Where-Object { [string]$_ -notmatch '^\\([^\\]+\\)*[^\\]+$' }).Count -gt 0) { $e.Add("$id`: sarcini = cai complete \...\nume") } }
      'cale' { if ([string](Get-Camp $c 'cale') -notmatch '^[A-Za-z]:\\') { $e.Add("$id`: cale locala / unitate (X:\...)") } }
      'edge' {
        $p = Get-Camp $c 'port'
        if (-not ($p -is [int] -and $p -ge 9222 -and $p -le 9399)) { $e.Add("$id`: port CDP in afara 9222-9399") }
        elseif ($porturi.ContainsKey($p)) { $e.Add("$id`: port CDP dublat") } else { $porturi[$p] = 1 }
        if ([string](Get-Camp $c 'profil') -notmatch '^[A-Za-z]:\\[^"]+$') { $e.Add("$id`: profil invalid") }
        $lw = Get-Camp $c 'lacat_wa'
        if ($lw -and @('owner', 'asistent') -notcontains [string]$lw) { $e.Add("$id`: lacat_wa owner/asistent") }
        foreach ($a in @(Get-Camp $c 'argumente_extra')) { if ($null -ne $a -and $script:ArgumenteEdgePermise -notcontains [string]$a) { $e.Add("$id`: argument Edge nepermis '$a'") } }
        $tids = @{}; $gazdeSimple = @{}
        $tab = @(Get-Camp $c 'taburi' | Where-Object { $null -ne $_ })
        if ($tab.Count -eq 0) { $e.Add("$id`: cel putin un tab (primul URL al pornirii)") }
        foreach ($t in $tab) {
          $tid = [string](Get-Camp $t 'id')
          if ($tid -notmatch '^[a-z0-9_]{2,40}$' -or $tids.ContainsKey($tid)) { $e.Add("$id`: tab id invalid/dublat '$tid'"); continue }; $tids[$tid] = 1
          $u = $null; try { $u = [Uri][string](Get-Camp $t 'url') } catch {}
          if ($null -eq $u -or -not $u.IsAbsoluteUri -or $u.Scheme -ne 'https' -or $u.Query -or $u.Fragment) { $e.Add("$id/$tid`: url doar https absolut, fara query / fragment"); continue }
          $g = [string](Get-Camp $t 'gazda')
          if ($g -notmatch '^[a-z0-9.-]+$' -or $u.Host -ne $g) { $e.Add("$id/$tid`: gazda url != gazda potrivirii") }
          # orice predicat trebuie sa fie adevarat pe URL-ul de deschidere (altfel tabul deschis nu s-ar recunoaste niciodata)
          $spec = [pscustomobject]@{ gazda = $g; cale_prefix = (Get-Camp $t 'cale_prefix'); cale_contine = (Get-Camp $t 'cale_contine') }
          if (-not (Test-PotrivireTab $u.AbsoluteUri $spec)) { $e.Add("$id/$tid`: url-ul nu se potriveste cu propria specificatie") }
          $mi = Get-Camp $t 'minim'; $ma = Get-Camp $t 'maxim'
          if (-not ($mi -is [int] -and $mi -ge 0 -and $mi -le 3 -and $ma -is [int] -and $ma -ge 0)) { $e.Add("$id/$tid`: minim 0-3 / maxim >= 0 (maxim 0 = nelimitat)") }
          elseif ($ma -gt 0 -and $mi -gt $ma) { $e.Add("$id/$tid`: minim > maxim") }
          # o singura specificatie fara predicat de cale pe aceeasi gazda (altfel doua specificatii ar cere doua taburi WhatsApp / Gemini)
          if (-not $spec.cale_prefix -and -not $spec.cale_contine) { if ($gazdeSimple.ContainsKey($g)) { $e.Add("$id/$tid`: a doua specificatie simpla pe $g") } else { $gazdeSimple[$g] = 1 } }
        }
      }
    }
  }
  $e
}

# ---------------------------------------------------------------------------------------------------------------
# Functii pure (testate in teste_pornire.ps1)
# ---------------------------------------------------------------------------------------------------------------
function Get-ProfilDinComanda([string]$Comanda) {
  if (-not $Comanda) { return '' }
  $m = [regex]::Match($Comanda, '--user-data-dir=(?:"([^"]+)"|(\S+))')
  if (-not $m.Success) { return '' }
  $p = if ($m.Groups[1].Success) { $m.Groups[1].Value } else { $m.Groups[2].Value }
  $p.TrimEnd('\')
}

function Test-AcelasiProfil([string]$a, [string]$b) {
  if (-not $a -or -not $b) { return $false }
  [string]::Equals($a.TrimEnd('\'), $b.TrimEnd('\'), [StringComparison]::OrdinalIgnoreCase)
}

function Test-EdgePrincipal([string]$Comanda) { $Comanda -and ($Comanda -notmatch '\s--type=') }

# Decizia pentru un Edge CDP. ProfilPids = PID-urile Edge principale cu profilul nostru; Ascultatori = @{pid; adresa} pe portul CDP;
# Necitibile = cate procese msedge.exe din sesiunea noastra au linia de comanda necitibila (nu se poate dovedi ca profilul e liber).
# Rezultat: OK | PORNESTE | PROFIL_FARA_CDP | PORT_STRAIN | PORT_EXPUS | NECUNOSCUT
function Get-DecizieEdge($ProfilPids, $Ascultatori, [int]$Necitibile = 0) {
  $pp = @($ProfilPids | Where-Object { $_ }); $asc = @($Ascultatori | Where-Object { $_ })
  if ($asc.Count -gt 0) {
    if (@($asc | Where-Object { @('127.0.0.1', '::1') -notcontains [string]$_.adresa }).Count -gt 0) { return 'PORT_EXPUS' }
    if (@($asc | Where-Object { $pp -notcontains [int]$_.pid }).Count -gt 0) { return 'PORT_STRAIN' }
    return 'OK'
  }
  if ($pp.Count -gt 0) { return 'PROFIL_FARA_CDP' }
  if ($Necitibile -gt 0) { return 'NECUNOSCUT' }
  'PORNESTE'
}

# Potrivirea unui tab (URL complet) cu {gazda, cale_prefix?, cale_contine?}. Doar https; predicatele pe CALE (nu pe query).
function Test-PotrivireTab([string]$Url, $Spec) {
  if (-not $Url) { return $false }
  $u = $null; try { $u = [Uri]$Url } catch { return $false }
  if (-not $u.IsAbsoluteUri -or $u.Scheme -ne 'https') { return $false }
  if ($u.Host -ne [string]$Spec.gazda) { return $false }
  $cp = Get-Camp $Spec 'cale_prefix'; $cc = Get-Camp $Spec 'cale_contine'
  if ($cp -and -not $u.AbsolutePath.StartsWith([string]$cp, [StringComparison]::Ordinal)) { return $false }
  if ($cc -and -not $u.AbsolutePath.Contains([string]$cc)) { return $false }
  $true
}

# Starea taburilor unui Edge pornit: lista @{ id; gasite; stare = OK|LIPSA|PREA_MULTE }. Scriptul NU deschide taburi intr-un
# browser in uz (r2): o lipsa sau un surplus se raporteaza, nu se repara.
function Get-StareTaburi($Pagini, $Taburi) {
  $rez = New-Object System.Collections.Generic.List[object]
  foreach ($t in @($Taburi | Where-Object { $_ })) {
    $n = @($Pagini | Where-Object { Test-PotrivireTab $_ $t }).Count
    $st = 'OK'
    if ($n -lt [int]$t.minim) { $st = 'LIPSA' } elseif ([int]$t.maxim -gt 0 -and $n -gt [int]$t.maxim) { $st = 'PREA_MULTE' }
    $rez.Add([pscustomobject]@{ id = [string]$t.id; gasite = $n; stare = $st })
  }
  $rez
}

# Argumentele de pornire Edge: CDP doar pe loopback, profilul, argumentele permise, apoi TOATE taburile obligatorii (de minim ori).
function Get-ArgumenteEdge($c) {
  $a = @("--remote-debugging-port=$($c.port)", '--remote-debugging-address=127.0.0.1', "--user-data-dir=`"$($c.profil)`"", '--no-first-run')
  foreach ($x in @(Get-Camp $c 'argumente_extra')) { if ($null -ne $x -and $script:ArgumenteEdgePermise -contains [string]$x) { $a += [string]$x } }
  foreach ($t in @(Get-Camp $c 'taburi' | Where-Object { $_ })) { for ($k = 0; $k -lt [int]$t.minim; $k++) { $a += ([Uri][string]$t.url).AbsoluteUri } }
  $a
}

# Garda WhatsApp (aceleasi fisiere ca wa_lacat.py: <dosar>\wa_tab_<cont>.lock, wa_mentenanta.lock; .wa_manual < 15 min sau in viitor).
# Se aplica inaintea PORNIRII unui Edge care tine un cont WhatsApp. Fail-closed: o eroare de citire = ocupat. '' = liber.
# Nu citeste continutul lacatului, doar existenta / data.
function Get-OcupatWa([string]$DosarLacat, [string]$Cont, [string]$FisierManual, [datetime]$Acum, [int]$ManualProaspatS = 900) {
  if (-not $Cont) { return '' }
  try {
    if (Test-Path -LiteralPath (Join-Path $DosarLacat "wa_tab_$Cont.lock")) { return "lacat WhatsApp ($Cont) luat" }
    if (Test-Path -LiteralPath (Join-Path $DosarLacat 'wa_mentenanta.lock')) { return 'mentenanta WhatsApp in curs' }
    if (Test-Path -LiteralPath $FisierManual) {
      $m = (Get-Item -LiteralPath $FisierManual -Force).LastWriteTime
      $varsta = ($Acum - $m).TotalSeconds
      if ($varsta -lt 0) { return 'lucru manual WhatsApp (ora in viitor)' }
      if ($varsta -lt $ManualProaspatS) { return 'lucru manual WhatsApp (< 15 min)' }
    }
    ''
  } catch { "lacat WhatsApp necitibil: $($_.Exception.GetType().Name)" }
}

function Get-NumePunteDinComanda([string]$Comanda) {
  if (-not $Comanda -or $Comanda -notmatch '\sremote-control(\s|$)') { return '' }
  $m = [regex]::Match($Comanda, '--name[= ](?:"([^"]+)"|(\S+))')
  if (-not $m.Success) { return '' }
  if ($m.Groups[1].Success) { $m.Groups[1].Value } else { $m.Groups[2].Value }
}

function ConvertTo-TextSigur([string]$t) {
  if (-not $t) { return $t }
  $t = [regex]::Replace($t, '\?\S*', '?<...>')
  $t = [regex]::Replace($t, '[A-Za-z0-9_-]{20,}', '<id>')
  $t
}

function Get-StareAgregata($Rezultate) {
  $ob = @(@($Rezultate) | Where-Object { $_.obligatoriu })
  if (@($ob | Where-Object { $_.stare -eq 'LIPSA' }).Count -gt 0) { return 'LIPSA' }
  if (@($ob | Where-Object { $_.stare -ne 'OK' }).Count -gt 0) { return 'NECUNOSCUT' }   # NECUNOSCUT sau orice stare neasteptata
  'OK'
}

function Get-CodIesire([string]$Agregat) { switch ($Agregat) { 'OK' { 0 } 'LIPSA' { 1 } default { 2 } } }

# Codul ultimei rulari a unei sarcini: 0 ok, 0x41301 ruleaza, 0x41303 nerulata inca, 0x800710E0 instanta noua refuzata cat ruleaza cea veche.
# In PS 5.1 literalul 0x800710E0 e Int32 negativ -> comparatie pe int64 fara semn.
function Test-CodSarcinaBun($Cod) {
  $v = [int64]$Cod; if ($v -lt 0) { $v += 4294967296 }
  @([int64]0, [int64]267009, [int64]267011, [int64]2147946720) -contains $v
}

# ---------------------------------------------------------------------------------------------------------------
# Sonde (doar citire). Orice esec AL SONDEI arunca (-> NECUNOSCUT), nu devine "lista goala".
# ---------------------------------------------------------------------------------------------------------------
function Get-InstantaneuProcese {
  $ses = (Get-Process -Id $PID).SessionId
  @(Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object {
    [pscustomobject]@{ pid = [int]$_.ProcessId; nume = [string]$_.Name; comanda = $_.CommandLine; sesiune = [int]$_.SessionId; sesiune_noastra = ([int]$_.SessionId -eq $ses) }
  })
}

# Toti ascultatorii TCP (enumerare completa, apoi filtru): un esec arunca, nu inseamna "port liber".
function Get-AscultatoriToate {
  @(Get-NetTCPConnection -State Listen -ErrorAction Stop | ForEach-Object { [pscustomobject]@{ port = [int]$_.LocalPort; pid = [int]$_.OwningProcess; adresa = [string]$_.LocalAddress } })
}
function Get-Ascultatori([int]$Port) { @(Get-AscultatoriToate | Where-Object { $_.port -eq $Port }) }

function Get-PaginiCdp([int]$Port, [int]$TimeoutS = 4) {
  # GET /json/list: NU navigheaza, NU reincarca. Doar paginile (type=page). Esec = exceptie.
  $l = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/list" -Method Get -TimeoutSec $TimeoutS -UseBasicParsing
  @($l | Where-Object { $_.type -eq 'page' } | ForEach-Object { [string]$_.url })
}

function Test-CdpRaspunde([int]$Port) {
  try { $null = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/version" -Method Get -TimeoutSec 3 -UseBasicParsing; $true } catch { $false }
}

function Test-TcpAccesibil([string]$Tinta, [int]$TimeoutMs = 3000) {
  $h, $p = $Tinta.Split(':'); $c = New-Object Net.Sockets.TcpClient
  try { $a = $c.BeginConnect($h, [int]$p, $null, $null); if (-not $a.AsyncWaitHandle.WaitOne($TimeoutMs)) { return $false }; $c.EndConnect($a); $true }
  catch { $false } finally { $c.Close() }
}

function Split-NumeSarcina([string]$Nume) {
  $i = $Nume.LastIndexOf('\'); @{ cale = $Nume.Substring(0, $i + 1); nume = $Nume.Substring($i + 1) }
}

# Toate sarcinile (o enumerare; esec = exceptie) -> cautare pe cale + nume.
function Get-SarciniToate { @(Get-ScheduledTask -ErrorAction Stop) }
function Find-Sarcina($Toate, [string]$Nume) {
  $s = Split-NumeSarcina $Nume
  @($Toate | Where-Object { $_.TaskPath -eq $s.cale -and $_.TaskName -eq $s.nume }) | Select-Object -First 1
}

# ---------------------------------------------------------------------------------------------------------------
# Evaluarea unei componente
# ---------------------------------------------------------------------------------------------------------------
function New-Rezultat($c, [string]$stare, [string]$detaliu, [string]$actiune = 'nimic', $date = $null) {
  [pscustomobject]@{ id = [string]$c.id; tip = [string]$c.tip; obligatoriu = [bool]$c.obligatoriu; stare = $stare; detaliu = $detaliu; actiune = $actiune; date = $date }
}

# Invelisul folosit de AMBELE scripturi: o exceptie in evaluare = NECUNOSCUT (niciodata OK / LIPSA ghicit).
function Get-StareSigura($c, $cfg, $Procese, [datetime]$Acum) {
  # o lista goala vine ca $null, iar "$null | Where-Object" ruleaza o data cu $_ = $null (StrictMode -> exceptie): normalizez
  $Procese = @($Procese | Where-Object { $null -ne $_ })
  try { Get-StareComponenta $c $cfg $Procese $Acum }
  catch { New-Rezultat $c 'NECUNOSCUT' ("nu s-a putut verifica: " + $_.Exception.GetType().Name) }
}

function Get-StareComponenta($c, $cfg, $Procese, [datetime]$Acum) {
  switch ([string]$c.tip) {
    'retea' {
      $ok = @(@($c.tinte) | Where-Object { Test-TcpAccesibil ([string]$_) })
      if ($ok.Count -gt 0) { return New-Rezultat $c 'OK' "accesibil: $($ok[0])" }
      return New-Rezultat $c 'LIPSA' 'fara conexiune spre tinte' 'asteapta'
    }
    'serviciu' {
      $s = @(Get-Service -ErrorAction Stop | Where-Object { $_.Name -eq [string]$c.serviciu })
      if ($s.Count -eq 0) { return New-Rezultat $c 'LIPSA' 'serviciul nu exista' }
      if ([string]$s[0].Status -eq 'Running') { return New-Rezultat $c 'OK' "ruleaza (pornire $($s[0].StartType))" }
      return New-Rezultat $c 'LIPSA' "stare $($s[0].Status) - pornirea unui serviciu cere admin, nu o face scriptul"
    }
    'port' {
      $asc = @(Get-Ascultatori ([int]$c.port))
      $act = if (Get-Camp $c 'sarcina') { 'porneste_sarcina' } else { 'nimic' }
      if ($asc.Count -eq 0) { return New-Rezultat $c 'LIPSA' "port $($c.port) nu asculta" $act }
      $np = Get-Camp $c 'nume_proces'
      $nume = @($asc | ForEach-Object { $a = $_; $p = @($Procese | Where-Object { $_.pid -eq $a.pid }); if ($p.Count) { $p[0].nume } else { "pid $($a.pid)" } } | Select-Object -Unique)
      if ($np -and @($nume | Where-Object { $_ -ne [string]$np }).Count -gt 0) { return New-Rezultat $c 'LIPSA' "portul $($c.port) e ascultat de $($nume -join ', '), nu (doar) de $np" }
      return New-Rezultat $c 'OK' "port $($c.port) ascultat de $($nume -join ', ')"
    }
    'proces' {
      # regex cu termen: un tipar patologic = NECUNOSCUT (exceptia urca la Get-StareSigura), nu blocaj
      $re = [regex]::new([string]$c.potrivire_comanda, 'IgnoreCase', $script:TimeoutRegex)
      $g = @($Procese | Where-Object { $_.nume -eq [string]$c.nume_proces -and $_.comanda -and $re.IsMatch([string]$_.comanda) })
      if ($g.Count -gt 0) { return New-Rezultat $c 'OK' "$($g.Count) proces(e)" }
      $nec = @($Procese | Where-Object { $_.nume -eq [string]$c.nume_proces -and $_.sesiune_noastra -and -not $_.comanda }).Count
      if ($nec -gt 0) { return New-Rezultat $c 'NECUNOSCUT' "$nec proces(e) $($c.nume_proces) cu linia de comanda necitibila" }
      $act = if (Get-Camp $c 'sarcina') { 'porneste_sarcina' } else { 'nimic' }
      return New-Rezultat $c 'LIPSA' 'procesul nu ruleaza' $act
    }
    'punti' {
      $nec = @($Procese | Where-Object { $_.nume -eq 'claude.exe' -and $_.sesiune_noastra -and -not $_.comanda }).Count
      $vii = @($Procese | Where-Object { $_.nume -eq 'claude.exe' } | ForEach-Object { Get-NumePunteDinComanda ([string]$_.comanda) } | Where-Object { $_ })
      $lipsa = @(@($c.nume) | Where-Object { $vii -notcontains [string]$_ })
      if ($lipsa.Count -eq 0) { return New-Rezultat $c 'OK' "$(@($c.nume).Count) punti pornite" }
      if ($nec -gt 0) { return New-Rezultat $c 'NECUNOSCUT' "lipsesc ($($lipsa -join ', ')), dar $nec proces(e) claude au linia de comanda necitibila" }
      # repornirea unei punti cazute e treaba supervizorului puntilor (sarcina lui, la 5 min); aici doar il pornim daca nu ruleaza
      return New-Rezultat $c 'LIPSA' ("lipsesc: " + ($lipsa -join ', ')) 'porneste_sarcina' @{ lipsa = $lipsa }
    }
    'cale' {
      # o unitate de retea cazuta poate bloca zeci de secunde: job cu termen de 15 s; job esuat / fara rezultat = NECUNOSCUT
      $j = Start-Job -ScriptBlock { param($p) [IO.Directory]::Exists($p) } -ArgumentList ([string]$c.cale)
      try {
        $gata = Wait-Job -Job $j -Timeout 15
        if (-not $gata) { return New-Rezultat $c 'NECUNOSCUT' "$($c.cale) nu raspunde in 15 s" }
        if ($j.State -ne 'Completed') { return New-Rezultat $c 'NECUNOSCUT' "verificarea $($c.cale) a esuat ($($j.State))" }
        $r = @(Receive-Job -Job $j -ErrorAction Stop)
        if ($r.Count -ne 1 -or $r[0] -isnot [bool]) { return New-Rezultat $c 'NECUNOSCUT' "verificarea $($c.cale) fara rezultat clar" }
        if ($r[0]) { return New-Rezultat $c 'OK' "$($c.cale) accesibil" }
        return New-Rezultat $c 'LIPSA' "$($c.cale) inaccesibil (unitatea nu e montata?)"
      } finally { Remove-Job -Job $j -Force -ErrorAction SilentlyContinue }
    }
    'sarcini' {
      $toate = Get-SarciniToate
      $lip = New-Object System.Collections.Generic.List[string]; $nec = New-Object System.Collections.Generic.List[string]
      foreach ($n in @($c.nume)) {
        $t = Find-Sarcina $toate ([string]$n)
        $nm = (Split-NumeSarcina ([string]$n)).nume
        if (-not $t) { $lip.Add("$nm`: lipseste"); continue }
        if ([string]$t.State -eq 'Disabled') { $lip.Add("$nm`: dezactivata"); continue }
        $i = $null; try { $i = $t | Get-ScheduledTaskInfo -ErrorAction Stop } catch {}
        if (-not $i) { $nec.Add("$nm`: starea nu s-a putut citi"); continue }
        if (-not (Test-CodSarcinaBun $i.LastTaskResult)) { $lip.Add(("{0}: ultima rulare a esuat (0x{1:X})" -f $nm, $i.LastTaskResult)) }
      }
      if ($lip.Count -gt 0) { return New-Rezultat $c 'LIPSA' ((@($lip) + @($nec)) -join '; ') }
      if ($nec.Count -gt 0) { return New-Rezultat $c 'NECUNOSCUT' (@($nec) -join '; ') }
      return New-Rezultat $c 'OK' "$(@($c.nume).Count) sarcini active, ultima rulare buna"
    }
    'edge' {
      $profPids = @($Procese | Where-Object { $_.nume -eq 'msedge.exe' -and (Test-EdgePrincipal ([string]$_.comanda)) -and (Test-AcelasiProfil (Get-ProfilDinComanda ([string]$_.comanda)) ([string]$c.profil)) } | ForEach-Object { $_.pid })
      $necit = @($Procese | Where-Object { $_.nume -eq 'msedge.exe' -and $_.sesiune_noastra -and -not $_.comanda }).Count
      $asc = @(Get-Ascultatori ([int]$c.port))
      $d = Get-DecizieEdge $profPids $asc $necit
      $dd = @{ decizie = $d }
      switch ($d) {
        'PORNESTE' { return New-Rezultat $c 'LIPSA' "Edge $($c.port) oprit" 'porneste_edge' $dd }
        'NECUNOSCUT' { return New-Rezultat $c 'NECUNOSCUT' "Edge $($c.port) nu asculta, dar $necit proces(e) Edge au linia de comanda necitibila (nu pot dovedi ca profilul e liber)" 'nimic' $dd }
        'PROFIL_FARA_CDP' { return New-Rezultat $c 'LIPSA' "profilul e deschis fara CDP pe $($c.port): il inchide un om, apoi porneste_tot il porneste (scriptul nu dubleaza fereastra)" 'nimic' $dd }
        'PORT_STRAIN' { return New-Rezultat $c 'LIPSA' "portul $($c.port) e ascultat de alt proces decat Edge cu profilul asteptat - refuz" 'nimic' $dd }
        'PORT_EXPUS' { return New-Rezultat $c 'LIPSA' "portul CDP $($c.port) asculta si in afara loopback - refuz" 'nimic' $dd }
      }
      $pagini = @(Get-PaginiCdp ([int]$c.port))     # esec = exceptie = NECUNOSCUT
      $dec = @(Get-StareTaburi $pagini @($c.taburi))
      $rau = @($dec | Where-Object { $_.stare -ne 'OK' })
      $det = "Edge $($c.port) pornit, $($pagini.Count) taburi"
      if ($rau.Count -gt 0) { $det += '; ' + (($rau | ForEach-Object { if ($_.stare -eq 'LIPSA') { "lipseste $($_.id)" } else { "$($_.id) de $($_.gasite) ori" } }) -join ', ') + ' (scriptul nu deschide / inchide taburi intr-un browser pornit)' }
      $st = if ($rau.Count -gt 0) { 'LIPSA' } else { 'OK' }
      return New-Rezultat $c $st $det 'nimic' @{ decizie = $d; taburi = $dec }
    }
  }
  New-Rezultat $c 'NECUNOSCUT' 'tip necunoscut'
}

# Starea Windows (doar citire). Din Winlogon se citeste DOAR valoarea AutoAdminLogon si LISTA numelor de valori
# (existenta DefaultPassword), niciodata datele altor valori.
function Get-InfoWindows {
  $k = Get-Item -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon' -ErrorAction Stop
  [pscustomobject]@{
    autologon = ([string]$k.GetValue('AutoAdminLogon', '') -eq '1')
    repornire_in_asteptare = (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired')
    pornit_la = (Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).LastBootUpTime.ToString('yyyy-MM-dd HH:mm')
  }
}
