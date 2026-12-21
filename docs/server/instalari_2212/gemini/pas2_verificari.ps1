# pas2_verificari.ps1 - Gemini v4.6.7, pasul 2 din RUNBOOK (NE-elevat; o data, inainte de pasul 3):
# hash-urile pachetului si ale fisierelor instalate, diff-urile asteptate (202 / 5 la gemini_pw.py, 38 / 0 la cgpt_pw.py),
# cele doua suite de teste (298 OK si 6 OK, fara "skipped") si copia markerului canalului pentru rollback.
# Testele ruleaza cod din dosarul de livrare (scriibil de utilizator): de aceea DOAR ne-elevat (scriptul refuza consola admin).
# Nu schimba nimic instalat. Iesire: 0 + "OK pas2_verificari" / 1 + "EROARE pas2_verificari <motiv>". Fisier ASCII.
param()
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'comun\comun_N.ps1')
. (Join-Path $PSScriptRoot 'variabile_v467.ps1')
Start-Jurnal $PSScriptRoot 'pas2_verificari'
try {
  foreach ($v in 'ManifestHash', 'GemHashNou', 'CgptHashNou', 'DiagHash', 'GemHashVechi', 'CgptHashVechi') {
    if ((Get-Variable -Name $v -ValueOnly) -notmatch '^[A-F0-9]{64}$') { throw "variabila $v nu e un hash" }
  }
  if (Test-Path -LiteralPath $Audit) { throw "$Audit exista deja (instalare inceputa?) - STOP, vezi Rollback in RUNBOOK" }
  # (a) manifestul si pachetul
  if ((Get-Sha "$Source\SHA256.json") -ne $ManifestHash) { throw 'Alt pachet (SHA256.json)' }
  $manifest = Get-Content -LiteralPath "$Source\SHA256.json" -Raw | ConvertFrom-Json
  if (@($manifest.PSObject.Properties).Count -ne 12) { throw 'Manifestul nu are 12 fisiere' }
  foreach ($e in $manifest.PSObject.Properties) {
    if ((Get-Sha (Join-Path $Source $e.Name)) -ine $e.Value) { throw "Hash diferit in pachet: $($e.Name)" }
    if ($e.Name -ne 'gemini_pw.py' -and (Get-Sha (Join-Path $Bin $e.Name)) -ine $e.Value) { throw "Difera de instalat: $($e.Name)" }
  }
  if ($manifest.'gemini_pw.py' -ine $GemHashNou) { throw 'gemini_pw.py din pachet nu e cel revizuit' }
  if ((Get-Sha "$Source\diag\captura_caseta.py") -ne $DiagHash) { throw 'diag\captura_caseta.py nu e cel revizuit' }
  if ((Get-Sha "$Bin\gemini_pw.py") -ne $GemHashVechi) { throw 'gemini_pw.py instalat nu e cel asteptat (v4.6.6 AC8773B8...)' }
  J 'manifest: 12 fisiere, 11 identice cu cele instalate, gemini_pw.py = cel revizuit; instalat acum = v4.6.6'
  # (b) diff gemini_pw.py: 202 linii (5 vechi, 197 noi)
  $d = @(Compare-Object -CaseSensitive (Get-Content -LiteralPath "$Bin\gemini_pw.py") (Get-Content -LiteralPath "$Source\gemini_pw.py"))
  $vechi = @($d | Where-Object SideIndicator -eq '<=')
  J ("diff gemini_pw.py: {0} linii, {1} vechi (<=):" -f $d.Count, $vechi.Count)
  J-Linii @($vechi | ForEach-Object { [string]$_.InputObject }) '  <= '
  if ($d.Count -ne 202 -or $vechi.Count -ne 5) { throw "Diff gemini_pw.py neasteptat: $($d.Count) / $($vechi.Count) (asteptat 202 / 5)" }
  # (c) cgpt_pw.py (in afara manifestului): instalat = vechi, pachet = nou, 38 linii toate noi
  if ((Get-Sha "$Bin\cgpt_pw.py") -ne $CgptHashVechi) { throw 'cgpt_pw.py instalat nu e cel asteptat (F451BBFD...)' }
  if ((Get-Sha "$Source\cgpt_pw.py") -ne $CgptHashNou) { throw 'cgpt_pw.py din pachet nu e cel revizuit' }
  $dc = @(Compare-Object -CaseSensitive (Get-Content -LiteralPath "$Bin\cgpt_pw.py") (Get-Content -LiteralPath "$Source\cgpt_pw.py"))
  $dcv = @($dc | Where-Object SideIndicator -eq '<=')
  J ("diff cgpt_pw.py: {0} linii, {1} vechi" -f $dc.Count, $dcv.Count)
  if ($dc.Count -ne 38 -or $dcv.Count -ne 0) { throw "Diff cgpt_pw.py neasteptat: $($dc.Count) / $($dcv.Count) (asteptat 38 / 0)" }
  # (d) testele (unittest scrie pe stderr; rezultatul = codul de iesire + linia finala EXACT "OK", fara "skipped")
  foreach ($t in @('test_gemini_pw.py', 'test_cgpt_pw.py')) {
    J "ruleaza teste: $t (poate dura cateva minute)"
    $r = Invoke-Proces $Python @('-I', "$Source\teste\$t") $t 1800
    $toate = @($r.out) + @($r.err)
    $ran = @($toate | Where-Object { $_ -match '^Ran \d+ tests? in ' })
    $fin = @($toate | Where-Object { $_ -match '^(OK|FAILED)' })
    J ("  {0} | {1} | cod {2}" -f ($ran -join ' '), ($fin -join ' '), $r.cod)
    $asteptatNr = if ($t -eq 'test_gemini_pw.py') { 298 } else { 6 }
    if ($r.cod -ne 0) { J-Linii ($toate | Select-Object -Last 40); throw "Testele $t au picat (cod $($r.cod))" }
    if ($ran.Count -ne 1 -or $ran[0] -notmatch "^Ran $asteptatNr tests? in ") { throw "$t`: asteptat 'Ran $asteptatNr tests', vazut '$($ran -join ' ')'" }
    if ($fin.Count -ne 1 -or $fin[0] -cne 'OK') { throw "$t`: linia finala '$($fin -join ' ')' (asteptat exact 'OK'; 'skipped' = Edge headless nu a pornit - STOP, intreaba chat-ul)" }
  }
  # (e) copia markerului pentru rollback - DOAR markerul lui v4.6.6 (nu suprascrie o copie buna la o reluare)
  if (Test-Path -LiteralPath $GemMarker) {
    $m = (Get-Content -LiteralPath $GemMarker -Raw).Trim()
    if ($m -match ('^CANAL_VALIDAT ' + $GemHashVechi + ' ')) {
      Copy-Item -LiteralPath $GemMarker -Destination ($GemMarker + $SufVechi) -Force
      J "markerul v4.6.6 copiat in $GemMarker$SufVechi (pentru rollback)"
    } elseif (Test-Path -LiteralPath ($GemMarker + $SufVechi)) {
      J "markerul curent nu e al lui v4.6.6; copia $GemMarker$SufVechi exista deja - o las neatinsa"
    } else { J "ATENTIE: markerul curent nu e al lui v4.6.6 si nu exista copie $SufVechi (rollback-ul nu va avea ce marker pune la loc)" }
  } else { J 'nu exista marker de canal (nimic de copiat)' }
  Stop-Jurnal $true
  exit $script:CodFinal
} catch {
  Stop-Jurnal $false $_.Exception.Message
  exit 1
}
