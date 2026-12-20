# blocheaza_ecran.ps1 - blocheaza sesiunea Windows imediat dupa logarea automata si VERIFICA blocarea (propunere; NU e instalat).
# Separat de porneste_tot (Jakarinos r1): protectia ecranului nu depinde de reusita pornirii, de asteptari sau de limita de timp.
# Sarcina propusa: la logarea contului serverului, FARA intarziere, Interactive, Limited (vezi README.md).
# LockWorkStation e asincron: dupa apel se asteapta cel mult 15 s aparitia LogonUI.exe in sesiunea curenta (ecranul de blocare).
# Sesiunea ramane logata: sarcinile, browserele si puntile continua sa ruleze.
# -DoarVerifica: nu blocheaza, doar spune daca sesiunea curenta e blocata (pentru proba / paznic).
# Iesire: 0 = blocata (confirmat); 1 = neconfirmat dupa 15 s; 2 = eroare. Scrie o linie pe stdout; nu scrie pe disc.
param([switch]$DoarVerifica)
$ErrorActionPreference = 'Stop'
function Test-SesiuneBlocata {
  $ses = (Get-Process -Id $PID).SessionId
  @(Get-CimInstance Win32_Process -Filter "Name='LogonUI.exe'" -ErrorAction Stop | Where-Object { [int]$_.SessionId -eq $ses }).Count -gt 0
}
try {
  if ($DoarVerifica) { if (Test-SesiuneBlocata) { 'BLOCATA'; exit 0 } else { 'DEBLOCATA'; exit 1 } }
  if (Test-SesiuneBlocata) { 'BLOCATA (deja)'; exit 0 }
  & "$env:SystemRoot\System32\rundll32.exe" user32.dll,LockWorkStation
  $pana = (Get-Date).AddSeconds(15)
  while ((Get-Date) -lt $pana) { if (Test-SesiuneBlocata) { 'BLOCATA'; exit 0 }; Start-Sleep -Milliseconds 500 }
  'NECONFIRMAT: ecranul de blocare nu a aparut in 15 s'; exit 1
} catch { "EROARE: $($_.Exception.GetType().Name)"; exit 2 }
