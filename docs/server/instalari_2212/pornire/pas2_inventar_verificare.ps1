# pas2_inventar_verificare.ps1 - Pornire automata, pasul 2 (NE-elevat, DOAR CITIRE; se poate rula oricand, si inainte de ziua instalarii):
#   1. inventar.ps1 (doar citire) -> jurnal\inventar_<data>.json (mascat: fara secrete, fara query-uri, fara emailuri);
#   2. verifica_pornire.ps1 cu componente.json REAL -> tabelul OK / LIPSA / NECUNOSCUT + JSON (valideaza si configuratia: invalid = EROARE);
#   3. porneste_tot.ps1 -Simulare (nimic pornit, nimic scris) -> ce AR face acum (cu serverul pornit: asteptat "nimic de facut");
#   4. blocheaza_ecran.ps1 -DoarVerifica -> starea sesiunii (nu blocheaza);
#   5. comparatia sarcinilor din config cu inventarul (lipsa / dezactivate / ale Gazpet neacoperite) + starea lansatorilor vechi.
# Toate scripturile ruleaza din livrare (verificate prin hash la pasul 1), NE-elevat. Nimic pornit, oprit sau scris in afara jurnalului.
# Iesire: 0 + "OK pas2_inventar_verificare" (configuratia valida si sondele au rulat; starea gasita e in jurnal) / 1 + "EROARE ...".
param()
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'comun\comun_N.ps1')
. (Join-Path $PSScriptRoot 'variabile_pornire.ps1')
Start-Jurnal $PSScriptRoot 'pas2_inventar_verificare'
$PS = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
function Invoke-Ps([string]$Script, [string[]]$Argumente, [string]$Eticheta, [int]$TimeoutS = 600) {
  Invoke-Proces $PS (@('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $SursaPornire $Script)) + $Argumente) $Eticheta $TimeoutS
}
try {
  $Verif = [ordered]@{ 'pornire_lib.ps1' = $HashPornireLib; 'porneste_tot.ps1' = $HashPornesteTot; 'verifica_pornire.ps1' = $HashVerificaPornire; 'blocheaza_ecran.ps1' = $HashBlocheazaEcran; 'inventar.ps1' = $HashInventar }
  foreach ($n in $Verif.Keys) { if ((Get-Sha (Join-Path $SursaPornire $n)) -ne $Verif[$n]) { throw "$n din livrare nu e cel revizuit (ruleaza pas1_livrare.ps1)" } }
  if ((Get-Sha $ConfigReal) -ne $ConfigHash) { throw 'componente.json nu e cel revizuit' }
  # 1. inventarul
  $inv = Join-Path $script:DirJurnal ("inventar_{0}.json" -f $script:Id)
  $r = Invoke-Ps 'inventar.ps1' @('-Iesire', $inv) 'inventar' 900
  J "inventar.ps1: cod $($r.cod) -> $inv"
  if (-not (Test-Path -LiteralPath $inv)) { throw 'inventar.ps1 nu a scris fisierul' }
  $I = Get-Content -LiteralPath $inv -Raw -Encoding UTF8 | ConvertFrom-Json
  # 2. verificarea cu configuratia reala
  $r = Invoke-Ps 'verifica_pornire.ps1' @('-Config', $ConfigReal) 'verifica'
  J "verifica_pornire.ps1: cod $($r.cod) (0 = OK, 1 = LIPSA, 2 = NECUNOSCUT / eroare)"
  J-Linii $r.out
  if (@($r.out | Where-Object { $_ -match '^VERIFICARE_EROARE' }).Count) { throw 'verifica_pornire: configuratia sau scriptul au dat eroare (vezi mai sus) - STOP, la Rocky' }
  $rj = Invoke-Ps 'verifica_pornire.ps1' @('-Config', $ConfigReal, '-Json') 'verifica_json'
  @($rj.out) | Set-Content -LiteralPath (Join-Path $script:DirJurnal ("verifica_{0}.json" -f $script:Id)) -Encoding UTF8
  # 3. simularea
  $r = Invoke-Ps 'porneste_tot.ps1' @('-Config', $ConfigReal, '-Simulare') 'simulare' 300
  J "porneste_tot.ps1 -Simulare: cod $($r.cod)"
  J-Linii $r.out
  if (@($r.out | Where-Object { $_ -match 'EROARE porneste_tot' }).Count) { throw 'simularea a dat eroare - STOP, la Rocky' }
  # 4. starea sesiunii
  $r = Invoke-Ps 'blocheaza_ecran.ps1' @('-DoarVerifica') 'blocare' 60
  J ("blocheaza_ecran.ps1 -DoarVerifica: {0} (cod {1})" -f ((@($r.out) -join ' ').Trim()), $r.cod)
  # 5. sarcinile: config vs inventar
  $cfg = Get-Content -LiteralPath $ConfigReal -Raw | ConvertFrom-Json
  $dinConfig = New-Object System.Collections.Generic.List[string]
  foreach ($c in @($cfg.componente)) {
    if ($c.PSObject.Properties.Name -contains 'sarcina') { $dinConfig.Add([string]$c.sarcina) }
    if ($c.tip -eq 'sarcini') { foreach ($n in @($c.nume)) { $dinConfig.Add([string]$n) } }
  }
  $inv2 = @{}; foreach ($s in @($I.sarcini)) { $inv2[[string]$s.nume] = $s }
  J 'Sarcinile din componente.json:'
  foreach ($n in @($dinConfig | Select-Object -Unique)) {
    if ($inv2.ContainsKey($n)) { $s = $inv2[$n]; J ("  {0,-45} {1,-9} ultima {2} cod {3}" -f $n, $s.stare, $s.ultima_rulare, $s.ultimul_cod) }
    else { J ("  {0,-45} LIPSESTE din Task Scheduler" -f $n) }
  }
  J 'Lansatorii vechi (se dezactiveaza la install_sarcina_logare.ps1):'
  foreach ($n in $SarciniVechi) { $k = '\' + $n; if ($inv2.ContainsKey($k)) { J ("  {0,-45} {1}" -f $k, $inv2[$k].stare) } else { J "  $k nu exista" } }
  foreach ($n in @($SarcinaBlocare, $SarcinaPornire)) { $k = '\' + $n; if ($inv2.ContainsKey($k)) { J "  ATENTIE: sarcina noua $k exista deja ($($inv2[$k].stare))" } }
  $caiVechi = @($SarciniVechi | ForEach-Object { '\' + $_ })
  $neac = @($inv2.Keys | Where-Object { $_ -match 'Gazpet' -and $dinConfig -notcontains $_ -and $caiVechi -notcontains $_ } | Sort-Object)
  J 'Sarcini Gazpet care NU sunt in componente.json (informativ: dezactivate / inlocuite / la cerere):'
  foreach ($n in $neac) { J ("  {0,-45} {1}" -f $n, $inv2[$n].stare) }
  foreach ($f in $ScurtaturiVechi) { J ("Scurtatura veche: {0} - {1}" -f $f, $(if (Test-Path -LiteralPath $f) { 'exista (se redenumeste la instalare)' } else { 'nu exista' })) }
  J ("Windows: autologon {0}, repornire in asteptare {1}" -f $I.pornire_windows.autologon, $I.pornire_windows.repornire_in_asteptare)
  Stop-Jurnal $true
  exit 0
} catch {
  Stop-Jurnal $false $_.Exception.Message
  exit 1
}
