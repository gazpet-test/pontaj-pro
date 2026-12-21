# dezinstaleaza_sarcina_logare.ps1 - Pornire automata, revenire (NE-elevat): scoate sarcinile "Blocare ecran la logare (Gazpet)" si
# "Pornire server (Gazpet)", REACTIVEAZA lansatorii vechi ai Edge-urilor si pune la loc scurtaturile vechi de pe Desktop (scoate
# "Porneste serverul (Gazpet).cmd"). Dupa el, serverul porneste ca inainte de 22.12 (Edge 9333 doar cu ChatGPT, 9335 manual).
# Daca Windows refuza reactivarea (sarcini create de admin): sarcini_vechi_ADMIN.ps1 -Reactiveaza prin lanseaza_admin.
# Dosarul C:\ProgramData\Gazpet\Pornire il scoate (redenumeste) dezinstaleaza_pornire_ADMIN.ps1, DUPA acest script.
# Iesire: 0 + "OK dezinstaleaza_sarcina_logare" / 1 + "EROARE ...". Fisier ASCII.
param()
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'comun\comun_N.ps1')
. (Join-Path $PSScriptRoot 'variabile_pornire.ps1')
. (Join-Path $PSScriptRoot 'functii_pornire_N.ps1')
Start-Jurnal $PSScriptRoot 'dezinstaleaza_sarcina_logare'
$erori = New-Object System.Collections.Generic.List[string]
try {
  # r3 (Jakarinos r2 P1): intai sarcinile noi dezactivate + instanta porneste_tot in curs oprita SI dovedita oprita; fara dovada = STOP
  # inainte de orice stergere / reactivare (sarcinile noi raman dezactivate, lansatorii vechi raman opriti)
  if (-not (Stop-PornireNoua 90)) { throw 'REVENIRE INCOMPLETA: nu pot confirma ca porneste_tot s-a oprit - sarcinile noi au ramas DEZACTIVATE, lansatorii vechi opriti; reia peste cateva minute' }
  foreach ($n in @($SarcinaBlocare, $SarcinaPornire)) {
    if (Get-SarcinaRadacina $n) {
      try { Unregister-ScheduledTask -TaskPath '\' -TaskName $n -Confirm:$false; J "  sarcina '$n' scoasa" } catch { $erori.Add("scoaterea '$n': $($_.Exception.Message)") }
    } else { J "  sarcina '$n' nu exista" }
  }
  # r2 (Jakarinos r1 P1): lansatorii vechi se reactiveaza DOAR daca s-a confirmat ca sarcina noua de pornire a disparut
  # (altfel doi lansatori automati pe aceleasi profiluri Edge); neconfirmat = STOP cu revenire incompleta
  $ramase = @()
  try { $ramase = @(@($SarcinaBlocare, $SarcinaPornire) | Where-Object { Get-SarcinaRadacina $_ }) } catch { throw "REVENIRE INCOMPLETA: nu pot verifica sarcinile noi ($($_.Exception.Message)) - lansatorii vechi raman opriti" }
  if ($ramase.Count) { throw ("REVENIRE INCOMPLETA: sarcini noi inca prezente ({0}) - lansatorii vechi raman opriti; {1}" -f ($ramase -join ', '), ($erori -join '; ')) }
  if (-not (Test-PornesteTotOprit)) { throw 'REVENIRE INCOMPLETA: porneste_tot a pornit din nou (scurtatura?) - lansatorii vechi raman opriti; reia' }
  foreach ($n in $SarciniVechi) {
    $t = Get-SarcinaRadacina $n
    if (-not $t) { J "  lansator vechi '$n' nu exista"; continue }
    if ([string]$t.State -ne 'Disabled') { J "  lansator vechi '$n' deja activ ($($t.State))"; continue }
    try { [void](Enable-ScheduledTask -TaskPath '\' -TaskName $n); J "  lansator vechi '$n' REACTIVAT" } catch { $erori.Add("reactivarea '$n' refuzata ($($_.Exception.Message)) -> sarcini_vechi_ADMIN.ps1 -Reactiveaza") }
  }
  foreach ($f in $ScurtaturiVechi) {
    if ((Test-Path -LiteralPath ($f + $SufixScurtatura)) -and -not (Test-Path -LiteralPath $f)) {
      Rename-Item -LiteralPath ($f + $SufixScurtatura) -NewName (Split-Path -Leaf $f); J "  scurtatura pusa la loc: $f"
    }
  }
  if (Test-Path -LiteralPath $ScurtaturaNoua) { Remove-Item -LiteralPath $ScurtaturaNoua; J "  scurtatura noua scoasa: $ScurtaturaNoua" }
  if ($erori.Count) { throw ($erori -join '; ') }
  J 'URMEAZA (daca se renunta de tot): dezinstaleaza_pornire_ADMIN.ps1 prin lanseaza_admin'
  Stop-Jurnal $true
  exit 0
} catch {
  Stop-Jurnal $false $_.Exception.Message
  exit 1
}
