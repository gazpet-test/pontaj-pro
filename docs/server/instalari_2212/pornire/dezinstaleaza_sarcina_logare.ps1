# dezinstaleaza_sarcina_logare.ps1 - Pornire automata, revenire (NE-elevat): scoate sarcinile "Blocare ecran la logare (Gazpet)" si
# "Pornire server (Gazpet)", REACTIVEAZA lansatorii vechi ai Edge-urilor si pune la loc scurtaturile vechi de pe Desktop (scoate
# "Porneste serverul (Gazpet).cmd"). Dupa el, serverul porneste ca inainte de 22.12 (Edge 9333 doar cu ChatGPT, 9335 manual).
# r4 (Jakarinos r3 P1): ordinea, ca doi lansatori sa nu coexiste niciodata:
#   1. scurtatura noua se RETRAGE (redenumita *.retras, reversibil) - nimeni nu mai poate porni porneste_tot din ea;
#   2. BARIERA (Enter-BarieraPornire): sarcinile noi dezactivate, porneste_tot in curs oprit, mutexul lui porneste_tot TINUT de acest script
#      pana la final (orice porneste_tot pornit intre timp iese imediat); fara bariera = STOP, nimic vechi reactivat;
#   3. sub bariera: sarcinile noi sterse si confirmate absente, apoi lansatorii vechi reactivati si scurtaturile vechi puse la loc;
#   4. bariera eliberata, scurtatura noua retrasa stearsa.
# Daca Windows refuza reactivarea (sarcini create de admin): sarcini_vechi_ADMIN.ps1 -Reactiveaza prin lanseaza_admin.
# Dosarul C:\ProgramData\Gazpet\Pornire il scoate (redenumeste) dezinstaleaza_pornire_ADMIN.ps1, DUPA acest script.
# Iesire: 0 + "OK dezinstaleaza_sarcina_logare" / 1 + "EROARE ..." (REVENIRE INCOMPLETA = starea sigura: nimic nou activ, nimic vechi reactivat).
param()
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'comun\comun_N.ps1')
. (Join-Path $PSScriptRoot 'variabile_pornire.ps1')
. (Join-Path $PSScriptRoot 'functii_pornire_N.ps1')
Start-Jurnal $PSScriptRoot 'dezinstaleaza_sarcina_logare'
$erori = New-Object System.Collections.Generic.List[string]
$retras = $ScurtaturaNoua + '.retras'
$mx = $null
try {
  # 1. scurtatura noua retrasa (reversibil)
  if (Test-Path -LiteralPath $ScurtaturaNoua) {
    if (Test-Path -LiteralPath $retras) { throw "exista deja $retras - lamureste de mana" }
    Rename-Item -LiteralPath $ScurtaturaNoua -NewName (Split-Path -Leaf $retras); J "  scurtatura noua retrasa: $retras"
  }
  # 2. bariera
  $mx = Enter-BarieraPornire 90
  if (-not $mx) { throw 'REVENIRE INCOMPLETA: nu pot opri / bloca porneste_tot - sarcinile noi au ramas DEZACTIVATE, lansatorii vechi opriti, scurtatura noua retrasa; reia peste cateva minute' }
  # 3. sub bariera
  foreach ($n in @($SarcinaBlocare, $SarcinaPornire)) {
    if (Get-SarcinaRadacina $n) {
      try { Unregister-ScheduledTask -TaskPath '\' -TaskName $n -Confirm:$false; J "  sarcina '$n' scoasa" } catch { $erori.Add("scoaterea '$n': $($_.Exception.Message)") }
    } else { J "  sarcina '$n' nu exista" }
  }
  $ramase = @()
  try { $ramase = @(@($SarcinaBlocare, $SarcinaPornire) | Where-Object { Get-SarcinaRadacina $_ }) } catch { throw "REVENIRE INCOMPLETA: nu pot verifica sarcinile noi ($($_.Exception.Message)) - lansatorii vechi raman opriti" }
  if ($ramase.Count) { throw ("REVENIRE INCOMPLETA: sarcini noi inca prezente, dezactivate ({0}) - lansatorii vechi raman opriti; {1}" -f ($ramase -join ', '), ($erori -join '; ')) }
  foreach ($n in $SarciniVechi) {
    $t = Get-SarcinaRadacina $n
    if (-not $t) { J "  lansator vechi '$n' nu exista"; continue }
    if ([string]$t.State -ne 'Disabled') { J "  lansator vechi '$n' deja activ ($($t.State))"; continue }
    try { [void](Enable-ScheduledTask -TaskPath '\' -TaskName $n); J "  lansator vechi '$n' REACTIVAT" } catch { $erori.Add("reactivarea '$n' refuzata ($($_.Exception.Message)) -> sarcini_vechi_ADMIN.ps1 -Reactiveaza") }
  }
  foreach ($f in $ScurtaturiVechi) {
    if ((Test-Path -LiteralPath ($f + $SufixScurtatura)) -and -not (Test-Path -LiteralPath $f)) {
      Rename-Item -LiteralPath ($f + $SufixScurtatura) -NewName (Split-Path -Leaf $f); J "  scurtatura veche pusa la loc: $f"
    }
  }
  if ($erori.Count) { throw ($erori -join '; ') }
  # 4. scurtatura noua retrasa nu mai e necesara (lansatorii vechi sunt din nou cei activi)
  Exit-BarieraPornire $mx; $mx = $null
  if (Test-Path -LiteralPath $retras) { Remove-Item -LiteralPath $retras; J "  scurtatura noua scoasa definitiv" }
  J 'URMEAZA (daca se renunta de tot): dezinstaleaza_pornire_ADMIN.ps1 prin lanseaza_admin'
  Stop-Jurnal $true
  exit $script:CodFinal
} catch {
  Exit-BarieraPornire $mx
  Stop-Jurnal $false $_.Exception.Message
  exit 1
}
