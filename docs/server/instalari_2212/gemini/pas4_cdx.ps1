# pas4_cdx.ps1 - Gemini v4.6.7, pasul 4 din RUNBOOK (NE-elevat, dupa pasul 3): legatura cdx (fisierele din bin certificate pentru
# Codex) e IDENTICA cu certificatul - v4.6.7 nu atinge niciun fisier din legatura cdx. Doar citire.
# -DupaRollback: aceeasi verificare a legaturii cdx, dar fisierele instalate trebuie sa fie cele de DINAINTE (v4.6.6).
# Iesire: 0 + "OK pas4_cdx" / 1 + "EROARE pas4_cdx <motiv>". Fisier ASCII.
param([switch]$DupaRollback)
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'comun\comun_N.ps1')
. (Join-Path $PSScriptRoot 'variabile_v467.ps1')
Start-Jurnal $PSScriptRoot 'pas4_cdx'
try {
  if ((Get-Sha "$Bin\cdx_security.ps1") -ne $CdxSecHash) { throw 'cdx_security.ps1 instalat are alt hash' }
  . "$Bin\cdx_security.ps1"
  $PAW_ROOT = $PawRoot
  $b = GetCdxBinding
  $c = Get-Content -LiteralPath "$Bin\cdx_sandbox_validat.json" -Raw | ConvertFrom-Json
  foreach ($k in $c.binding.bin.PSObject.Properties) {
    if ([string]$b.bin[$k.Name] -cne [string]$k.Value) { throw "Legatura cdx difera: $($k.Name)" }
  }
  if (@($b.bin.Keys).Count -ne @($c.binding.bin.PSObject.Properties).Count) { throw 'Legatura cdx: alt numar de fisiere' }
  J ('Legatura cdx identica cu certificatul (' + @($b.bin.Keys).Count + ' fisiere)')
  # starea instalata dupa pasul 3 (informativ + verificare)
  # r2 (Jakarinos r1 P2): -DupaRollback verifica versiunea RESTAURATA (v4.6.6 + cgpt_pw.py vechi + manifestul de dinainte)
  if ($DupaRollback) { $Instalat = [ordered]@{ 'gemini_pw.py' = $GemHashVechi; 'cgpt_pw.py' = $CgptHashVechi; 'SHA256.json' = $ManifestHashVechi }; $ce = 'v4.6.6 (dupa rollback)' }
  else { $Instalat = [ordered]@{ 'gemini_pw.py' = $GemHashNou; 'cgpt_pw.py' = $CgptHashNou; 'SHA256.json' = $ManifestHash }; $ce = 'v4.6.7 (cel revizuit)' }
  foreach ($n in $Instalat.Keys) {
    $h = Get-Sha (Join-Path $Bin $n)
    if ($h -ne $Instalat[$n]) { throw "$n instalat = $h, nu $ce" }
    J ("{0} instalat = {1} ({2})" -f $n, $ce, $h)
  }
  Stop-Jurnal $true
  exit $script:CodFinal
} catch {
  Stop-Jurnal $false $_.Exception.Message
  exit 1
}
