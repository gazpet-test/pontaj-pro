# pornire_lib.ps1 - functiile comune pentru porneste_tot.ps1 (pornire idempotenta) si verifica_pornire.ps1 (OK / LIPSA).
# O singura definitie pentru "ce inseamna pornit" (L19): ambele scripturi folosesc ACELEASI functii de mai jos, iar
# teste_pornire.ps1 le testeaza pe cazuri fixe, fara retea si fara procese.
# Windows PowerShell 5.1. Fara secrete: nu citeste continutul niciunui fisier secret, nu logheaza URL-uri cu id-uri.
Set-StrictMode -Version 2.0

$script:TipuriComponente = @('retea', 'serviciu', 'edge', 'proces', 'port', 'punti', 'sarcini', 'cale')

# ---------------------------------------------------------------------------------------------------------------
# Configuratia (componente.json): citire + validare stricta. Orice abatere = eroare (fail-closed), nu "ignor campul".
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

function Test-ConfigPornire($cfg) {
  $e = New-Object System.Collections.Generic.List[string]
  if (-not (Test-Proprietate $cfg 'versiune') -or $cfg.versiune -ne 1) { $e.Add('versiune trebuie sa fie 1') }
  if (-not (Test-Proprietate $cfg 'componente') -or @($cfg.componente).Count -eq 0) { $e.Add('componente lipsa'); return $e }
  if (-not (Test-Proprietate $cfg 'edge_exe') -or -not ([string]$cfg.edge_exe -match '^[A-Za-z]:\\.+\\msedge\.exe$')) { $e.Add('edge_exe invalid') }
  if (-not (Test-Proprietate $cfg 'dosar_lacat_wa') -or -not ([string]$cfg.dosar_lacat_wa -match '^[A-Za-z]:\\')) { $e.Add('dosar_lacat_wa invalid') }
  if (-not (Test-Proprietate $cfg 'fisier_wa_manual') -or -not ([string]$cfg.fisier_wa_manual -match '^[A-Za-z]:\\')) { $e.Add('fisier_wa_manual invalid') }
  $ids = @{}; $porturi = @{}
  foreach ($c in @($cfg.componente)) {
    $id = [string]$c.id
    if ($id -notmatch '^[a-z0-9_]{2,40}$') { $e.Add("id invalid: '$id'"); continue }
    if ($ids.ContainsKey($id)) { $e.Add("id dublat: $id") }; $ids[$id] = 1
    if ($script:TipuriComponente -notcontains [string]$c.tip) { $e.Add("$id`: tip necunoscut '$($c.tip)'"); continue }
    if (-not (Test-Proprietate $c 'obligatoriu') -or $c.obligatoriu -isnot [bool]) { $e.Add("$id`: obligatoriu trebuie sa fie true/false") }
    switch ([string]$c.tip) {
      'retea' { if (@($c.tinte).Count -eq 0 -or @($c.tinte | Where-Object { [string]$_ -notmatch '^[a-z0-9.-]+:\d{1,5}$' }).Count -gt 0) { $e.Add("$id`: tinte host:port") } }
      'serviciu' { if ([string]$c.serviciu -notmatch '^[A-Za-z0-9_.-]{2,80}$') { $e.Add("$id`: serviciu invalid") } }
      'port' { if (-not ($c.port -is [int] -and $c.port -gt 0 -and $c.port -lt 65536)) { $e.Add("$id`: port invalid") } }
      'proces' { if ([string]$c.potrivire_comanda -eq '' -or [string]$c.nume_proces -notmatch '^[A-Za-z0-9_. -]+\.exe$') { $e.Add("$id`: proces fara potrivire / nume_proces") }
                 else { try { [void][regex]::new([string]$c.potrivire_comanda) } catch { $e.Add("$id`: regex invalid") } } }
      'punti' { if (@($c.nume).Count -eq 0) { $e.Add("$id`: lista de punti goala") } }
      'sarcini' { if (@($c.nume).Count -eq 0) { $e.Add("$id`: lista de sarcini goala") } }
      'cale' { if ([string]$c.cale -notmatch '^[A-Za-z]:\\') { $e.Add("$id`: cale locala / unitate (X:\...)") } }
      'edge' {
        if (-not ($c.port -is [int] -and $c.port -ge 9222 -and $c.port -le 9399)) { $e.Add("$id`: port CDP in afara 9222-9399") }
        elseif ($porturi.ContainsKey($c.port)) { $e.Add("$id`: port CDP dublat") } else { $porturi[$c.port] = 1 }
        if ([string]$c.profil -notmatch '^[A-Za-z]:\\[^"]+$') { $e.Add("$id`: profil invalid") }
        if ((Test-Proprietate $c 'lacat_wa') -and $c.lacat_wa -and @('owner', 'asistent') -notcontains [string]$c.lacat_wa) { $e.Add("$id`: lacat_wa owner/asistent") }
        $tids = @{}
        foreach ($t in @($c.taburi)) {
          if ($null -eq $t) { continue }
          $tid = [string]$t.id
          if ($tid -notmatch '^[a-z0-9_]{2,40}$' -or $tids.ContainsKey($tid)) { $e.Add("$id`: tab id invalid/dublat '$tid'"); continue }; $tids[$tid] = 1
          $u = $null; try { $u = [Uri][string]$t.url } catch {}
          if ($null -eq $u -or $u.Scheme -ne 'https' -or -not $u.IsAbsoluteUri) { $e.Add("$id/$tid`: url doar https absolut"); continue }
          if ([string]$t.gazda -notmatch '^[a-z0-9.-]+$' -or $u.Host -ne [string]$t.gazda) { $e.Add("$id/$tid`: gazda url != gazda potrivirii") }
          if ((Test-Proprietate $t 'cale_contine') -and $t.cale_contine -and -not $u.AbsolutePath.Contains([string]$t.cale_contine)) { $e.Add("$id/$tid`: url nu contine cale_contine") }
          if (-not ($t.minim -is [int] -and $t.minim -ge 0 -and $t.maxim -is [int] -and $t.maxim -ge 0)) { $e.Add("$id/$tid`: minim/maxim intregi >= 0 (maxim 0 = nelimitat)") }
          elseif ($t.maxim -gt 0 -and $t.minim -gt $t.maxim) { $e.Add("$id/$tid`: minim > maxim") }
        }
      }
    }
  }
  $e
}

# ---------------------------------------------------------------------------------------------------------------
# Functii pure (testate in teste_pornire.ps1)
# ---------------------------------------------------------------------------------------------------------------
# Profilul (--user-data-dir) din linia de comanda a unui msedge.exe; '' daca lipseste. Accepta cu si fara ghilimele.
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

# Procesul principal al Edge (nu copil --type=...).
function Test-EdgePrincipal([string]$Comanda) { $Comanda -and ($Comanda -notmatch '\s--type=') }

# Decizia pentru un Edge CDP:
#   ProfilPids    = PID-urile proceselor Edge principale cu profilul nostru
#   Ascultatori   = lista @{ pid; adresa } care asculta pe portul CDP
# Rezultat: OK | PORNESTE | PROFIL_FARA_CDP | PORT_STRAIN | PORT_EXPUS
function Get-DecizieEdge($ProfilPids, $Ascultatori) {
  $pp = @($ProfilPids | Where-Object { $_ }); $asc = @($Ascultatori | Where-Object { $_ })
  if ($asc.Count -gt 0) {
    if (@($asc | Where-Object { @('127.0.0.1', '::1') -notcontains [string]$_.adresa }).Count -gt 0) { return 'PORT_EXPUS' }
    if (@($asc | Where-Object { $pp -notcontains [int]$_.pid }).Count -gt 0) { return 'PORT_STRAIN' }
    return 'OK'
  }
  if ($pp.Count -gt 0) { return 'PROFIL_FARA_CDP' }   # Edge cu profilul nostru, fara CDP: o lansare noua ar deschide o fereastra in el
  'PORNESTE'
}

# Potrivirea unui tab (URL complet) cu specificatia {gazda, cale_prefix?, cale_contine?}. Doar http(s).
function Test-PotrivireTab([string]$Url, $Spec) {
  if (-not $Url) { return $false }
  $u = $null; try { $u = [Uri]$Url } catch { return $false }
  if (-not $u.IsAbsoluteUri -or @('https', 'http') -notcontains $u.Scheme) { return $false }
  if ($u.Host -ne [string]$Spec.gazda) { return $false }
  if ((Test-Proprietate $Spec 'cale_prefix') -and $Spec.cale_prefix -and -not $u.AbsolutePath.StartsWith([string]$Spec.cale_prefix, [StringComparison]::Ordinal)) { return $false }
  if ((Test-Proprietate $Spec 'cale_contine') -and $Spec.cale_contine -and -not $u.AbsolutePath.Contains([string]$Spec.cale_contine)) { return $false }
  $true
}

# Pagini "in tranzitie" (inca se incarca dupa pornire): nu se poate decide ce lipseste pana nu se aseaza.
function Test-PaginaInTranzitie([string]$Url) {
  -not $Url -or $Url -eq 'about:blank' -or $Url.StartsWith('chrome-error:') -or $Url.StartsWith('edge://newtab') -or $Url.StartsWith('chrome://newtab')
}

# Decizia pe taburi. Pagini = URL-urile paginilor (type=page). Ocupat = lacat WhatsApp / lucru manual / alt motiv (text) sau ''.
# Rezultat: lista @{ id; gasite; stare = OK|LIPSA|PREA_MULTE; actiune = nimic|deschide|amanat; url }.
function Get-DecizieTaburi($Pagini, $Taburi, [string]$Ocupat) {
  $rez = New-Object System.Collections.Generic.List[object]
  foreach ($t in @($Taburi | Where-Object { $_ })) {
    $n = @($Pagini | Where-Object { Test-PotrivireTab $_ $t }).Count
    $stare = 'OK'; $act = 'nimic'
    if ($n -lt [int]$t.minim) { $stare = 'LIPSA'; $act = if ($Ocupat) { 'amanat' } else { 'deschide' } }
    elseif ([int]$t.maxim -gt 0 -and $n -gt [int]$t.maxim) { $stare = 'PREA_MULTE' }
    $rez.Add([pscustomobject]@{ id = [string]$t.id; gasite = $n; stare = $stare; actiune = $act; url = [string]$t.url; deschide = ([int]$t.minim - $n) })
  }
  $rez
}

# Lacatul tab-ului WhatsApp (acelasi fisier ca wa_lacat.py: <dosar>\wa_tab_<cont>.lock) + garda de mentenanta + lucrul manual
# (.wa_manual mai nou de 15 min sau cu ora in viitor). Fail-closed: o eroare de citire = ocupat.
# Intoarce '' (liber) sau motivul. Nu citeste continutul lacatului, doar existenta / data.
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

# Procesele puntilor: numele din `claude remote-control --name "<nume>"`.
function Get-NumePunteDinComanda([string]$Comanda) {
  if (-not $Comanda -or $Comanda -notmatch '\sremote-control(\s|$)') { return '' }
  $m = [regex]::Match($Comanda, '--name[= ](?:"([^"]+)"|(\S+))')
  if (-not $m.Success) { return '' }
  if ($m.Groups[1].Success) { $m.Groups[1].Value } else { $m.Groups[2].Value }
}

# Masca pentru jurnal: fara query, fara id-uri lungi.
function ConvertTo-TextSigur([string]$t) {
  if (-not $t) { return $t }
  $t = [regex]::Replace($t, '\?\S*', '?<...>')
  $t = [regex]::Replace($t, '[A-Za-z0-9_-]{20,}', '<id>')
  $t
}

# Starea agregata: LIPSA doar daca o componenta OBLIGATORIE lipseste.
function Get-StareAgregata($Rezultate) {
  $r = @($Rezultate)
  if (@($r | Where-Object { $_.stare -eq 'LIPSA' -and $_.obligatoriu }).Count -gt 0) { return 'LIPSA' }
  if (@($r | Where-Object { $_.stare -eq 'AVERTISMENT' -or ($_.stare -eq 'LIPSA' -and -not $_.obligatoriu) }).Count -gt 0) { return 'AVERTISMENT' }
  'OK'
}

# ---------------------------------------------------------------------------------------------------------------
# Sonde (doar citire): procese, porturi, CDP /json/list (GET), servicii, sarcini programate.
# ---------------------------------------------------------------------------------------------------------------
function Get-InstantaneuProcese {
  @(Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object {
    [pscustomobject]@{ pid = [int]$_.ProcessId; nume = [string]$_.Name; comanda = [string]$_.CommandLine; creat = $_.CreationDate }
  })
}

function Get-Ascultatori([int]$Port) {
  @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | ForEach-Object {
    [pscustomobject]@{ pid = [int]$_.OwningProcess; adresa = [string]$_.LocalAddress }
  })
}

function Get-PaginiCdp([int]$Port, [int]$TimeoutS = 4) {
  # GET /json/list: NU navigheaza, NU reincarca. Doar paginile (type=page).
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

# Evaluarea unei componente = rezultat @{ id; tip; obligatoriu; stare = OK|LIPSA|AVERTISMENT|INFO; detaliu; actiune; date }.
# actiune = ce ar face porneste_tot (nimic / porneste_edge / deschide_taburi / porneste_sarcina / asteapta), calculata AICI, o singura data.
function New-Rezultat($c, [string]$stare, [string]$detaliu, [string]$actiune = 'nimic', $date = $null) {
  [pscustomobject]@{ id = [string]$c.id; tip = [string]$c.tip; obligatoriu = [bool]$c.obligatoriu; stare = $stare; detaliu = $detaliu; actiune = $actiune; date = $date }
}

function Get-StareComponenta($c, $cfg, $Procese, [datetime]$Acum) {
  switch ([string]$c.tip) {
    'retea' {
      $ok = @(@($c.tinte) | Where-Object { Test-TcpAccesibil ([string]$_) })
      if ($ok.Count -gt 0) { return New-Rezultat $c 'OK' "accesibil: $($ok[0])" }
      return New-Rezultat $c 'LIPSA' 'fara conexiune spre tinte' 'asteapta'
    }
    'serviciu' {
      $s = Get-Service -Name ([string]$c.serviciu) -ErrorAction SilentlyContinue
      if (-not $s) { return New-Rezultat $c 'LIPSA' 'serviciul nu exista' }
      if ([string]$s.Status -eq 'Running') { return New-Rezultat $c 'OK' "ruleaza (pornire $($s.StartType))" }
      return New-Rezultat $c 'LIPSA' "stare $($s.Status) - pornirea unui serviciu cere admin, nu o face scriptul"
    }
    'port' {
      $asc = @(Get-Ascultatori ([int]$c.port))   # @(): un singur ascultator vine ca obiect, nu lista (StrictMode -> .Count arunca)
      if ($asc.Count -gt 0) {
        $p = $Procese | Where-Object { $_.pid -eq $asc[0].pid } | Select-Object -First 1
        $nume = if ($p) { $p.nume } else { "pid $($asc[0].pid)" }
        if ((Test-Proprietate $c 'nume_proces') -and $c.nume_proces -and $nume -ne [string]$c.nume_proces) { return New-Rezultat $c 'AVERTISMENT' "portul $($c.port) e ascultat de $nume, nu de $($c.nume_proces)" }
        return New-Rezultat $c 'OK' "port $($c.port) ascultat de $nume"
      }
      $act = if ((Test-Proprietate $c 'sarcina') -and $c.sarcina) { 'porneste_sarcina' } else { 'nimic' }
      $st = if ($c.obligatoriu) { 'LIPSA' } else { 'INFO' }
      return New-Rezultat $c $st "port $($c.port) nu asculta" $act
    }
    'proces' {
      $re = [regex]::new([string]$c.potrivire_comanda, 'IgnoreCase')
      $g = @($Procese | Where-Object { $_.nume -eq [string]$c.nume_proces -and $_.comanda -and $re.IsMatch($_.comanda) })
      if ($g.Count -gt 0) { return New-Rezultat $c 'OK' "$($g.Count) proces(e)" }
      $act = if ((Test-Proprietate $c 'sarcina') -and $c.sarcina) { 'porneste_sarcina' } else { 'nimic' }
      $st = if ($c.obligatoriu) { 'LIPSA' } else { 'INFO' }
      return New-Rezultat $c $st 'procesul nu ruleaza' $act
    }
    'punti' {
      $vii = @($Procese | Where-Object { $_.nume -eq 'claude.exe' } | ForEach-Object { Get-NumePunteDinComanda $_.comanda } | Where-Object { $_ })
      $lipsa = @(@($c.nume) | Where-Object { $vii -notcontains [string]$_ })
      if ($lipsa.Count -eq 0) { return New-Rezultat $c 'OK' "$(@($c.nume).Count) punti pornite" }
      return New-Rezultat $c 'LIPSA' ("lipsesc: " + ($lipsa -join ', ')) 'porneste_sarcina' @{ lipsa = $lipsa }
    }
    'cale' {
      # o unitate de retea cazuta poate bloca Test-Path zeci de secunde: verificarea ruleaza intr-un job cu termen de 15 s
      $j = Start-Job -ScriptBlock { param($p) [IO.Directory]::Exists($p) } -ArgumentList ([string]$c.cale)
      $gata = Wait-Job -Job $j -Timeout 15
      $ex = if ($gata) { [bool](Receive-Job -Job $j) } else { $null }
      Remove-Job -Job $j -Force -ErrorAction SilentlyContinue
      $st = if ($c.obligatoriu) { 'LIPSA' } else { 'INFO' }
      if ($null -eq $ex) { return New-Rezultat $c $st "$($c.cale) nu raspunde in 15 s" }
      if ($ex) { return New-Rezultat $c 'OK' "$($c.cale) accesibil" }
      return New-Rezultat $c $st "$($c.cale) inaccesibil (unitatea nu e montata?)"
    }
    'sarcini' {
      $prob = New-Object System.Collections.Generic.List[string]
      foreach ($n in @($c.nume)) {
        $s = Split-NumeSarcina ([string]$n)
        $t = Get-ScheduledTask -TaskPath $s.cale -TaskName $s.nume -ErrorAction SilentlyContinue
        if (-not $t) { $prob.Add("$($s.nume): lipseste"); continue }
        if ([string]$t.State -eq 'Disabled') { $prob.Add("$($s.nume): dezactivata"); continue }
        $i = $t | Get-ScheduledTaskInfo -ErrorAction SilentlyContinue
        # 0 = ok, 0x41301 (267009) = ruleaza, 0x41303 (267011) = nerulata inca, 0x800710E0 (2147946720) = instanta noua refuzata
        # cat ruleaza cea veche; restul = ultima rulare a esuat. Zecimal + [int64]: in PS 5.1 literalul 0x800710E0 e Int32 NEGATIV.
        $cod = if ($i) { [int64]$i.LastTaskResult } else { [int64]0 }; if ($cod -lt 0) { $cod += 4294967296 }
        if ($i -and @([int64]0, [int64]267009, [int64]267011, [int64]2147946720) -notcontains $cod) { $prob.Add(("{0}: ultima rulare 0x{1:X}" -f $s.nume, $i.LastTaskResult)) }
      }
      if ($prob.Count -eq 0) { return New-Rezultat $c 'OK' "$(@($c.nume).Count) sarcini active" }
      $st = if (@($prob | Where-Object { $_ -match 'lipseste|dezactivata' }).Count -gt 0 -and $c.obligatoriu) { 'LIPSA' } else { 'AVERTISMENT' }
      return New-Rezultat $c $st ($prob -join '; ')
    }
    'edge' {
      $profPids = @($Procese | Where-Object { $_.nume -eq 'msedge.exe' -and (Test-EdgePrincipal $_.comanda) -and (Test-AcelasiProfil (Get-ProfilDinComanda $_.comanda) ([string]$c.profil)) } | ForEach-Object { $_.pid })
      $asc = @(Get-Ascultatori ([int]$c.port))
      $d = Get-DecizieEdge $profPids $asc
      $dd = @{ decizie = $d }
      switch ($d) {
        'PORNESTE' { return New-Rezultat $c 'LIPSA' "Edge $($c.port) oprit" 'porneste_edge' $dd }
        'PROFIL_FARA_CDP' { return New-Rezultat $c 'LIPSA' "profilul e deschis fara CDP pe $($c.port): trebuie inchis de un om, apoi pornit din nou (scriptul nu dubleaza fereastra)" 'nimic' $dd }
        'PORT_STRAIN' { return New-Rezultat $c 'LIPSA' "portul $($c.port) e ascultat de alt proces decat Edge cu profilul asteptat - refuz" 'nimic' $dd }
        'PORT_EXPUS' { return New-Rezultat $c 'LIPSA' "portul CDP $($c.port) asculta si in afara loopback - refuz" 'nimic' $dd }
      }
      # OK: verific taburile (doar GET /json/list)
      $pagini = $null
      try { $pagini = Get-PaginiCdp ([int]$c.port) } catch { return New-Rezultat $c 'AVERTISMENT' "CDP $($c.port) nu raspunde la /json/list" }
      $lac = if ((Test-Proprietate $c 'lacat_wa') -and $c.lacat_wa) { [string]$c.lacat_wa } else { '' }
      $ocupat = Get-OcupatWa ([string]$cfg.dosar_lacat_wa) $lac ([string]$cfg.fisier_wa_manual) $Acum
      $tranz = @($pagini | Where-Object { Test-PaginaInTranzitie $_ }).Count
      $dec = @(Get-DecizieTaburi $pagini @($c.taburi) $ocupat)
      $lip = @($dec | Where-Object { $_.stare -eq 'LIPSA' })
      $mult = @($dec | Where-Object { $_.stare -eq 'PREA_MULTE' })
      $det = "Edge $($c.port) pornit, $(@($pagini).Count) taburi"
      if ($lip.Count -gt 0) { $det += "; lipsesc: " + (($lip | ForEach-Object { $_.id }) -join ', ') }
      if ($mult.Count -gt 0) { $det += "; prea multe: " + (($mult | ForEach-Object { "$($_.id)=$($_.gasite)" }) -join ', ') }
      if ($ocupat -and $lip.Count -gt 0) { $det += "; amanat: $ocupat" }
      $act = if ($lip.Count -gt 0 -and -not $ocupat) { 'deschide_taburi' } else { 'nimic' }
      $st = if ($lip.Count -gt 0) { 'LIPSA' } elseif ($mult.Count -gt 0) { 'AVERTISMENT' } else { 'OK' }
      return New-Rezultat $c $st $det $act @{ decizie = $d; taburi = $dec; in_tranzitie = $tranz; ocupat = $ocupat }
    }
  }
  New-Rezultat $c 'LIPSA' 'tip necunoscut'
}

# Starea Windows relevanta pentru pornire (doar citire; parola autologon NU se citeste, doar existenta valorii in registry).
function Get-InfoWindows {
  $wl = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon' -ErrorAction SilentlyContinue
  [pscustomobject]@{
    autologon = ([string]$wl.AutoAdminLogon -eq '1')
    repornire_in_asteptare = (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired')
    pornit_la = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToString('yyyy-MM-dd HH:mm')
  }
}
