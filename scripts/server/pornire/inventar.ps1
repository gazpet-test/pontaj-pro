# inventar.ps1 - inventarul serverului AI, DOAR CITIRE (Rocky, 20.12.2026)
# Nu porneste / opreste nimic, nu navigheaza taburi (CDP: doar GET /json/list si /json/version),
# nu citeste continutul secretelor (doar existenta / numele fisierelor).
# Liniile de comanda si titlurile sunt mascate (tokenuri, chei, emailuri, siruri lungi).
# Iesire: JSON pe stdout (sau -Iesire <fisier.json>).
param([string]$Iesire = '', [switch]$CuTitluri)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

function Mascheaza([string]$t) {
  if (-not $t) { return $t }
  $t = [regex]::Replace($t, '(https?://[^\s"?#]+)[?#][^\s"]*', '$1?<...>')   # fara query / fragment (nonce, coduri de login)
  $t = [regex]::Replace($t, '(?i)(?<![A-Za-z])((?:--?)?(?:token|key|secret|passw(?:or)?d|pwd|pass|apikey|api-key|auth|bearer|cookie)[a-z_-]*)([=: ]+)("[^"]*"|\S+)', '$1$2***')
  $t = [regex]::Replace($t, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '<email>')
  $t = [regex]::Replace($t, '\b[A-Za-z0-9_\-]{40,}\b', '<lung>')
  $t = [regex]::Replace($t, '\+?\b4?07\d{8}\b', '<tel>')
  if ($t.Length -gt 400) { $t = $t.Substring(0, 400) + '...' }
  return $t
}

$r = [ordered]@{}
$r.generat_la = (Get-Date).ToString('yyyy-MM-ddTHH:mm:sszzz')
$os = Get-CimInstance Win32_OperatingSystem
$r.sistem = [ordered]@{
  calculator = $env:COMPUTERNAME; utilizator = $env:USERNAME
  windows = "$($os.Caption) $($os.Version) build $($os.BuildNumber)"
  pornit_la = $os.LastBootUpTime.ToString('yyyy-MM-ddTHH:mm:sszzz')
}
try { $r.sistem.sesiuni_logate = @((quser 2>$null) | ForEach-Object { ($_ -replace '\s{2,}', ' | ').Trim() }) } catch {}

# --- procese relevante ---
$numeRel = '^(msedge|claude|node|python|python3|pythonw|py|bash|pwsh|powershell|codex|ollama|ollama app|tailscale|tailscaled|tailscale-ipn|deno|java|javaw|wsl|wslhost|cmd|desktop-commander|ssh|sshd|git|gh|Code)\.exe$'
$toate = Get-CimInstance Win32_Process
$dupaPid = @{}; foreach ($p in $toate) { $dupaPid[[int]$p.ProcessId] = $p }
$procese = foreach ($p in $toate) {
  if ($p.Name -notmatch $numeRel) { continue }
  $cl = [string]$p.CommandLine
  # Edge: doar procesul principal al fiecarui profil (fara --type=)
  if ($p.Name -eq 'msedge.exe' -and $cl -match '--type=') { continue }
  if ($p.Name -eq 'cmd.exe' -and -not $cl) { continue }
  $par = $dupaPid[[int]$p.ParentProcessId]
  $own = $null; try { $o = Invoke-CimMethod -InputObject $p -MethodName GetOwner -ErrorAction Stop; $own = "$($o.Domain)\$($o.User)" } catch {}
  [ordered]@{
    pid = [int]$p.ProcessId; nume = $p.Name; parinte_pid = [int]$p.ParentProcessId
    parinte = if ($par) { $par.Name } else { '(iesit)' }
    pornit = if ($p.CreationDate) { $p.CreationDate.ToString('yyyy-MM-dd HH:mm') } else { '' }
    sesiune = [int]$p.SessionId; cont = $own
    comanda = Mascheaza $cl
  }
}
$r.procese = @($procese)

# --- porturi in ascultare ---
# r2 (Jakarinos r1): "doar_local" calculat peste TOTI ascultatorii portului (un port poate asculta si pe loopback si pe alta interfata)
$r.porturi = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Group-Object LocalPort | Sort-Object { [int]$_.Name } | ForEach-Object {
  $g = @($_.Group)
  [ordered]@{
    port = [int]$_.Name
    doar_local = (@($g | Where-Object { @('127.0.0.1', '::1') -notcontains [string]$_.LocalAddress }).Count -eq 0)
    procese = @($g | ForEach-Object { $pp = $dupaPid[[int]$_.OwningProcess]; if ($pp) { "$($pp.Name) ($($_.OwningProcess))" } else { "pid $($_.OwningProcess)" } } | Select-Object -Unique)
  }
})

# --- Edge CDP: taburi (doar origine + titlu mascat), fara navigare ---
$r.edge_cdp = @(foreach ($port in 9222, 9223, 9333, 9334, 9335, 9336) {
  $v = $null; $l = $null
  try { $v = Invoke-RestMethod -Uri "http://127.0.0.1:$port/json/version" -TimeoutSec 3 } catch {}
  if (-not $v) { continue }
  try { $l = Invoke-RestMethod -Uri "http://127.0.0.1:$port/json/list" -TimeoutSec 3 } catch {}
  $ownerPid = (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
  $op = if ($ownerPid) { $dupaPid[[int]$ownerPid] } else { $null }
  $profil = ''; if ($op -and $op.CommandLine -match '--user-data-dir="?([^"]+?)"?(\s--|$)') { $profil = $Matches[1] }
  [ordered]@{
    port = $port; browser = $v.Browser; pid = [int]$ownerPid; profil = $profil
    pornit = if ($op -and $op.CreationDate) { $op.CreationDate.ToString('yyyy-MM-dd HH:mm') } else { '' }
    taburi = @($l | Where-Object { $_.type -eq 'page' } | ForEach-Object {
      # r2: http(s) -> origine + primul segment de cale; alte scheme -> doar schema; titlul doar cu -CuTitluri (implicit omis)
      $u = [string]$_.url; $baza = '<url necitibil>'
      try { $uu = [Uri]$u; if ($uu.Scheme -in 'http', 'https') { $baza = $uu.GetLeftPart('Authority') + ($uu.AbsolutePath -replace '^(/[^/]*).*', '$1') } else { $baza = $uu.Scheme + ':' } } catch {}
      $tit = '<omis>'
      if ($CuTitluri) { $tit = Mascheaza ([string]$_.title); if ($tit.Length -gt 70) { $tit = $tit.Substring(0, 70) + '...' } }
      [ordered]@{ url = $baza; titlu = $tit }
    })
  }
})

# --- Task Scheduler (non-Microsoft) ---
$r.sarcini = @(Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { $_.TaskPath -notlike '\Microsoft\*' } | ForEach-Object {
  $i = $_ | Get-ScheduledTaskInfo -ErrorAction SilentlyContinue
  [ordered]@{
    nume = "$($_.TaskPath)$($_.TaskName)"; stare = [string]$_.State; autor = Mascheaza ([string]$_.Author)
    cont = [string]$_.Principal.UserId; logon = [string]$_.Principal.LogonType; nivel = [string]$_.Principal.RunLevel
    declansatoare = @($_.Triggers | ForEach-Object { ($_.CimClass.CimClassName -replace '^MSFT_Task', '' -replace 'Trigger$', '') + $(if ($_.StartBoundary) { " de la $($_.StartBoundary)" } else { '' }) + $(if ($_.Repetition.Interval) { " la $($_.Repetition.Interval)" } else { '' }) + $(if ($_.Delay) { " intarziere $($_.Delay)" } else { '' }) + $(if (-not $_.Enabled) { ' (dezactivat)' } else { '' }) })
    actiuni = @($_.Actions | ForEach-Object { Mascheaza ("$($_.Execute) $($_.Arguments)".Trim()) })
    ultima_rulare = if ($i -and $i.LastRunTime -and $i.LastRunTime.Year -gt 2000) { $i.LastRunTime.ToString('yyyy-MM-dd HH:mm') } else { '' }
    ultimul_cod = if ($i) { '0x{0:X}' -f $i.LastTaskResult } else { '' }
    urmatoarea = if ($i -and $i.NextRunTime) { $i.NextRunTime.ToString('yyyy-MM-dd HH:mm') } else { '' }
  }
})

# --- servicii non-Microsoft (dupa calea binarului si producator) ---
$r.servicii = @(Get-CimInstance Win32_Service | Where-Object {
  $pn = [string]$_.PathName
  $pn -and $pn -notmatch '(?i)\\Windows\\(system32|SysWOW64|servicing|Microsoft\.NET|WinSxS)\\' -and $pn -notmatch '(?i)\\Windows Defender\\|\\Microsoft\\Edge\\|\\Microsoft Update Health|\\Windows Defender Advanced'
} | ForEach-Object {
  [ordered]@{ nume = $_.Name; afisat = $_.DisplayName; stare = $_.State; pornire = $_.StartMode; cont = $_.StartName; binar = Mascheaza ([string]$_.PathName) }
})

# --- Startup: Run din registry + dosarele Startup ---
$chei = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\RunOnce',
        'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run'
$r.startup_registry = @(foreach ($k in $chei) {
  $it = Get-ItemProperty -Path $k -ErrorAction SilentlyContinue
  if (-not $it) { continue }
  foreach ($pr in $it.PSObject.Properties) { if ($pr.Name -like 'PS*') { continue }; [ordered]@{ cheie = $k; nume = $pr.Name; comanda = Mascheaza ([string]$pr.Value) } }
})
$dosare = @([Environment]::GetFolderPath('Startup'), [Environment]::GetFolderPath('CommonStartup'))
$sh = New-Object -ComObject WScript.Shell
$r.startup_dosare = @(foreach ($d in $dosare) {
  Get-ChildItem -LiteralPath $d -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'desktop.ini' } | ForEach-Object {
    $tinta = ''
    if ($_.Extension -eq '.lnk') { try { $lk = $sh.CreateShortcut($_.FullName); $tinta = Mascheaza ("$($lk.TargetPath) $($lk.Arguments)".Trim()) } catch {} }
    [ordered]@{ dosar = $d; fisier = $_.Name; tinta = $tinta; modificat = $_.LastWriteTime.ToString('yyyy-MM-dd') }
  }
})

# --- programe instalate (Uninstall din registry) ---
$uk = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
$r.programe = @(Get-ItemProperty $uk -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -and -not $_.SystemComponent -and -not $_.ParentKeyName } |
  Sort-Object DisplayName -Unique | ForEach-Object { [ordered]@{ nume = $_.DisplayName; versiune = $_.DisplayVersion; producator = $_.Publisher; instalat = $_.InstallDate } })

# --- unelte din PATH (versiuni) ---
$r.unelte = @(foreach ($u in 'claude', 'node', 'npm', 'python', 'python3', 'py', 'git', 'gh', 'codex', 'ollama', 'tailscale', 'deno', 'wsl', 'java', 'winget', 'agy') {
  $c = Get-Command $u -ErrorAction SilentlyContinue | Select-Object -First 1
  [ordered]@{ unealta = $u; cale = if ($c) { $c.Source } else { '' } }
})

# --- autologon / actualizari / alimentare (fara parola: doar daca exista valoarea) ---
# r2 (Jakarinos r1): din Winlogon se citesc DOAR valorile numite + LISTA numelor (existenta DefaultPassword), niciodata datele ei
$wk = Get-Item -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon' -ErrorAction SilentlyContinue
$wl = [pscustomobject]@{
  AutoAdminLogon = if ($wk) { $wk.GetValue('AutoAdminLogon', '') } else { '' }
  DefaultUserName = if ($wk) { $wk.GetValue('DefaultUserName', '') } else { '' }
  PSObject_Nume = if ($wk) { @($wk.GetValueNames()) } else { @() }
}
$au = Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -ErrorAction SilentlyContinue
$wu = Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' -ErrorAction SilentlyContinue
$ux = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings' -ErrorAction SilentlyContinue
$ra = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Winlogon' -ErrorAction SilentlyContinue
$r.pornire_windows = [ordered]@{
  autologon = [string]$wl.AutoAdminLogon
  autologon_utilizator_setat = [bool]$wl.DefaultUserName
  autologon_parola_in_registry = [bool]($wl.PSObject_Nume -contains 'DefaultPassword')
  autologon_lsa = 'necitit (secret LSA)'
  repornire_aplicatii_la_logare = [string]$ra.RestartApps
  wu_politica_AUOptions = [string]$au.AUOptions
  wu_NoAutoRebootWithLoggedOnUsers = [string]$au.NoAutoRebootWithLoggedOnUsers
  wu_SetActiveHours = [string]$wu.SetActiveHours
  wu_ore_active = "$($ux.ActiveHoursStart)-$($ux.ActiveHoursEnd)"
  wu_ore_active_politica = "$($wu.ActiveHoursStart)-$($wu.ActiveHoursEnd)"
  wu_pauza_pana_la = [string]$ux.PauseUpdatesExpiryTime
  repornire_in_asteptare = (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired')
}
try { $r.pornire_windows.alimentare = @((powercfg /getactivescheme) + (powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE | Select-String 'Current AC'))  } catch {}

# --- dosare de lucru + secrete (doar existenta / nume) ---
$r.dosare = @(foreach ($d in 'C:\Users\Gazpet-Ai\claude-tasks', 'C:\Users\Public\paw-data', 'C:\Users\Gazpet-Ai\claude-redari', 'C:\Users\Gazpet-Ai\.claude-redari',
                           'C:\ProgramData\Gazpet', 'C:\ProgramData\Gazpet\Paw\bin', 'C:\Users\Public\claude-server', 'C:\Users\Public\instal', 'C:\Users\Gazpet-Ai\unelte',
                           'C:\Users\Gazpet-Ai\gazpet-erp', 'C:\Users\Gazpet-Ai\gazpet-erp-redari', 'C:\Users\Gazpet-Ai\rdr-wt', 'C:\Users\Public\paw') {
  $e = Test-Path -LiteralPath $d
  [ordered]@{ dosar = $d; exista = $e; intrari = if ($e) { @(Get-ChildItem -LiteralPath $d -Force -ErrorAction SilentlyContinue).Count } else { 0 } }
})
$sec = 'C:\Users\Gazpet-Ai\.secrete'
$r.secrete_existenta = [ordered]@{
  dosar_secrete = (Test-Path -LiteralPath $sec)
  fisiere_nume = @(Get-ChildItem -LiteralPath $sec -File -Force -ErrorAction SilentlyContinue | ForEach-Object Name)
  pgpass = (Test-Path -LiteralPath (Join-Path $env:APPDATA 'postgresql\pgpass.conf'))
  credential_manager = 'necitit (doar existenta la cerere)'
}

$json = $r | ConvertTo-Json -Depth 8
if ($Iesire) { [IO.File]::WriteAllText($Iesire, $json, (New-Object Text.UTF8Encoding $false)); "INVENTAR_GATA $Iesire" } else { $json }
