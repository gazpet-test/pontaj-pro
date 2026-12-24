# comun_N.ps1 - functii comune pentru scripturile NE-elevate din install_2212 (se incarca cu ". comun_N.ps1"). Fisier ASCII.
# NU se foloseste in scripturile *_ADMIN.ps1 (acelea sunt de sine statatoare: in consola elevata nu se incarca nimic din dosare
# scriibile de utilizator).
# Fara Set-StrictMode aici: pasii incarca si cdx_security.ps1 / pornire_lib.ps1, care se ruleaza ca in RUNBOOK (pornire_lib isi
# seteaza singura StrictMode).

$script:FisJurnal = $null
$script:DirJurnal = $null
$script:NumePas = ''
$script:Id = Get-Date -Format 'yyyyMMdd-HHmmss'
$script:JurnalNescris = $false
$script:CodFinal = 1

function Test-Elevat {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Jurnalul pasului: <dosarul pasului>\jurnal\<pas>_<data-ora>.log (UTF-8 fara BOM). Refuza consola elevata.
function Start-Jurnal([string]$Dosar, [string]$Nume) {
  if (Test-Elevat) { throw 'Acest pas se ruleaza NE-elevat (consola normala a contului), nu ca administrator.' }
  $d = Join-Path $Dosar 'jurnal'
  if (-not (Test-Path -LiteralPath $d)) { [void](New-Item -ItemType Directory -Path $d) }
  $script:DirJurnal = $d
  $script:NumePas = $Nume
  $script:FisJurnal = Join-Path $d ('{0}_{1}.log' -f $Nume, $script:Id)
  J ('START {0} (calculator {1}, utilizator {2}, PowerShell {3})' -f $Nume, $env:COMPUTERNAME, $env:USERNAME, $PSVersionTable.PSVersion)
}

function J([string]$m) {
  $l = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $m
  Write-Host $l
  # r5 (Jakarinos r4 P2): scrierea jurnalului nu arunca niciodata (ar intrerupe o revenire); esecul se retine si intra in rezultatul final
  if ($script:FisJurnal) { try { [IO.File]::AppendAllText($script:FisJurnal, $l + "`r`n", (New-Object Text.UTF8Encoding $false)) } catch { $script:JurnalNescris = $true } }
}

# Ultima linie a pasului: "OK <pas>" sau "EROARE <pas> <motiv>" (si in jurnal). $script:CodFinal = 0 doar pentru OK cu jurnal complet;
# jurnal nescris = EROARE (cu mentiunea ca pasul s-a facut). Pasii ies cu "exit $script:CodFinal".
# r6 (Jakarinos r5 P2): codul final se stabileste DUPA scrierea liniei OK si dupa reverificarea indicatorului (si ultima scriere poate pica);
# atunci ultima linie de pe ecran devine EROARE si codul 1.
function Stop-Jurnal([bool]$Ok, [string]$Motiv = '') {
  $script:CodFinal = 1
  if ($Ok -and -not $script:JurnalNescris) {
    J ('OK ' + $script:NumePas)
    if (-not $script:JurnalNescris) { $script:CodFinal = 0; return }
  }
  if ($Ok) { J ('EROARE ' + $script:NumePas + ' - pasul S-A FACUT, dar jurnalul NU s-a scris complet (' + $script:FisJurnal + '): copiaza iesirea pentru chat') }
  else { J ('EROARE ' + $script:NumePas + ' ' + $Motiv + $(if ($script:JurnalNescris) { ' (si jurnalul NU s-a scris complet)' } else { '' })) }
}

# Ruleaza un program, cu iesirea (stdout / stderr) in fisiere din jurnal; intoarce @{ cod; out; err }. Timeout = proces oprit + exceptie.
# Argumentele cu spatii se pun intre ghilimele (Start-Process le lipeste cu spatii).
function Invoke-Proces([string]$Exe, [string[]]$Argumente, [string]$Eticheta, [int]$TimeoutS = 1800) {
  if (-not $script:DirJurnal) { throw 'Start-Jurnal lipseste' }
  $o = Join-Path $script:DirJurnal ('{0}_{1}_{2}.out.txt' -f $script:NumePas, $script:Id, $Eticheta)
  $e = Join-Path $script:DirJurnal ('{0}_{1}_{2}.err.txt' -f $script:NumePas, $script:Id, $Eticheta)
  $arg = @($Argumente | ForEach-Object { if ([string]$_ -match '\s') { '"' + [string]$_ + '"' } else { [string]$_ } })
  $p = Start-Process -FilePath $Exe -ArgumentList $arg -RedirectStandardOutput $o -RedirectStandardError $e -NoNewWindow -PassThru
  $null = $p.Handle   # PS 5.1: fara handle citit devreme, ExitCode poate iesi gol
  if (-not $p.WaitForExit($TimeoutS * 1000)) { try { $p.Kill() } catch {}; throw ('{0}: depasit {1} s (proces oprit)' -f $Eticheta, $TimeoutS) }
  $p.WaitForExit()
  $out = @(); $err = @()
  if (Test-Path -LiteralPath $o) { $out = @(Get-Content -LiteralPath $o -Encoding UTF8) }
  if (Test-Path -LiteralPath $e) { $err = @(Get-Content -LiteralPath $e -Encoding UTF8) }
  [pscustomobject]@{ cod = $p.ExitCode; out = $out; err = $err }
}

# SHA-256 al unui fisier (litere mari).
function Get-Sha([string]$Cale) { (Get-FileHash -LiteralPath $Cale -Algorithm SHA256).Hash.ToUpperInvariant() }

# Liniile unei iesiri in jurnal (cu prefix), fara sa le interpreteze.
# (fara @(...) in jurul unei List[T]: in PS 5.1 poate arunca "Argument types do not match"; foreach peste $null = zero iteratii)
function J-Linii($Linii, [string]$Prefix = '  | ') { foreach ($x in $Linii) { J ($Prefix + [string]$x) } }
