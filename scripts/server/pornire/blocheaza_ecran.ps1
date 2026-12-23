# blocheaza_ecran.ps1 - blocheaza sesiunea Windows imediat dupa logarea automata si VERIFICA blocarea (propunere; NU e instalat).
# Separat de porneste_tot: protectia ecranului nu depinde de reusita pornirii, de asteptari sau de limita de timp.
# Sarcina propusa: la logarea contului serverului, FARA intarziere, Interactive, Limited (vezi README.md).
# Starea sesiunii se citeste din Windows (WTSQuerySessionInformation / WTSSessionInfoEx -> SessionFlags), nu dupa procese:
# BLOCAT | DEBLOCAT | NECUNOSCUT. LockWorkStation e asincron: dupa apel se asteapta cel mult 15 s starea BLOCAT.
# Sesiunea ramane logata: sarcinile, browserele si puntile continua sa ruleze.
# -DoarVerifica: nu blocheaza, doar spune starea sesiunii curente.
# Iesire: 0 = BLOCAT confirmat; 1 = neconfirmat (DEBLOCAT / NECUNOSCUT dupa 15 s); 2 = eroare. O linie pe stdout; nu scrie pe disc.
param([switch]$DoarVerifica)
$ErrorActionPreference = 'Stop'
try {
  . (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'pornire_lib.ps1')
  $s = Get-StareBlocareSesiune
  if ($DoarVerifica) { $s; if ($s -eq 'BLOCAT') { exit 0 } else { exit 1 } }
  if ($s -eq 'BLOCAT') { 'BLOCAT (deja)'; exit 0 }
  & "$env:SystemRoot\System32\rundll32.exe" user32.dll,LockWorkStation
  $pana = (Get-Date).AddSeconds(15)
  while ((Get-Date) -lt $pana) { Start-Sleep -Milliseconds 500; $s = Get-StareBlocareSesiune; if ($s -eq 'BLOCAT') { 'BLOCAT'; exit 0 } }
  "NECONFIRMAT: starea sesiunii dupa 15 s = $s"; exit 1
} catch { "EROARE: $($_.Exception.GetType().Name)"; exit 2 }
