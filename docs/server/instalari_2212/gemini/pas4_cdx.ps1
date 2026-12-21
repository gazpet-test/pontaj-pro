# pas4_cdx.ps1 - Gemini v4.6.7, pasul 4 din RUNBOOK (NE-elevat, dupa pasul 3): legatura cdx (fisierele din bin certificate pentru
# Codex) e IDENTICA cu certificatul - v4.6.7 nu atinge niciun fisier din legatura cdx. Doar citire.
# Iesire: 0 + "OK pas4_cdx" / 1 + "EROARE pas4_cdx <motiv>". Fisier ASCII.
param()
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
  $Instalat = [ordered]@{ 'gemini_pw.py' = $GemHashNou; 'cgpt_pw.py' = $CgptHashNou; 'SHA256.json' = $ManifestHash }
  foreach ($n in $Instalat.Keys) {
    $h = Get-Sha (Join-Path $Bin $n)
    if ($h -ne $Instalat[$n]) { throw "$n instalat = $h, nu cel revizuit (pasul 3 nu s-a terminat?)" }
    J ("{0} instalat = cel revizuit ({1})" -f $n, $h)
  }
  Stop-Jurnal $true
  exit 0
} catch {
  Stop-Jurnal $false $_.Exception.Message
  exit 1
}
